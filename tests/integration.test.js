import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import app from '../index.js';
import Assessment from '../models/Assessment.modal.js';
import Counter from '../models/Counter.modal.js';
import Admin from '../models/Admin.modal.js';
import Consultant from '../models/Consultant.modal.js';
import Blog from '../models/Blog.modal.js';
import Task from '../models/Task.modal.js';
import Testimonial from '../models/Testimonial.modal.js';

// Exercises the real Express middleware/controllers, with only persistence mocked.
// Never touches a production MongoDB, SMTP, Cloudinary or Zoho account.
test('Stanstead API integration (mock persistence)', async t => {
  process.env.JWT_SECRET = 'test-only-secret';
  delete process.env.AUCWIN_API_KEY;delete process.env.WHATSAPP_TOKEN;
  delete process.env.SMTP_HOST;
  const adminId = new mongoose.Types.ObjectId().toString();
  const consultantId = new mongoose.Types.ObjectId().toString();
  const records = new Map(); let sequence = 0; const tasks = new Map();
  const persist = (doc, map) => { doc.save = async () => { await doc.validate(); map.set(String(doc._id), doc); return doc; }; return doc; };
  t.mock.method(Admin, 'findById', async id => id === adminId ? {_id:adminId,name:'Test Admin',email:'admin@example.invalid'} : null);
  t.mock.method(Consultant,'findById',async id => id === consultantId ? {_id:consultantId,name:'Test Consultant',email:'consultant@example.invalid',role:'consultant',active:true} : null);
  t.mock.method(Counter,'findOneAndUpdate',async () => ({seq:++sequence}));
  t.mock.method(Assessment,'create',async obj => persist(new Assessment(obj),records).save());
  t.mock.method(Assessment,'findById',id => { const result=Promise.resolve(records.get(String(id)) || null); result.select=()=>result; return result; });
  t.mock.method(Assessment,'updateOne',async (filter,update) => {const doc=records.get(String(filter._id)); if(doc) for(const [key,value] of Object.entries(update.$set||{})) { if(key === "attachments.$.zohoId") doc.attachments.id(filter["attachments._id"]).zohoId=value; else doc.set(key,value); }return {matchedCount:doc?1:0};});
  t.mock.method(Task,'create',async obj => persist(new Task(obj),tasks).save());
  t.mock.method(Task,'findById',async id => tasks.get(String(id))||null);
  const blogMap=new Map(); const blog=await persist(new Blog({title:'Old title',slug:'old-title',content:'<p>Old content</p>',gallery:['https://example.invalid/image.jpg'],published:true}),blogMap).save();
  t.mock.method(Blog,'findById',async id => blogMap.get(String(id))||null);
  t.mock.method(Blog,'exists',async ()=>null);
  const testimonials=new Map(); const testimonial=await persist(new Testimonial({name:'Test',review:'Old review',rating:5}),testimonials).save();
  t.mock.method(Testimonial,'findById',async id=>testimonials.get(String(id))||null);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base=`http://127.0.0.1:${server.address().port}/api`;
  const auth=jwt.sign({id:adminId,type:'admin'},process.env.JWT_SECRET);
  const consultant=jwt.sign({id:consultantId,type:'consultant'},process.env.JWT_SECRET);
  let ip=1;
  const request=(path,{method='GET',body,token,origin}={})=>fetch(base+path,{method,headers:{'X-Forwarded-For':`198.51.100.${++ip}`,...(token?{Authorization:`Bearer ${token}`}:{ }),...(origin?{Origin:origin}:{}),...(body && !(body instanceof FormData)?{'Content-Type':'application/json'}:{})},body:body instanceof FormData?body:body?JSON.stringify(body):undefined});
  let queryId, assessmentId, fileId;
  await t.test('CORS preflight allows admin PUT and Authorization', async()=>{const res=await fetch(base+'/admin/blogs/'+blog.id,{method:'OPTIONS',headers:{Origin:'https://admin.example.invalid','Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'authorization,content-type'}});assert.equal(res.status,204);assert.equal(res.headers.get('access-control-allow-origin'),'https://admin.example.invalid');assert.match(res.headers.get('access-control-allow-methods'),/PUT/);});
  await t.test('query form saves full enquiry and document before CRM',async()=>{const form=new FormData();form.set('payload',JSON.stringify({firstName:'Example',middleName:'Middle',lastName:'Person',email:'visitor@example.invalid',phone:'+15145550123',dob:'1990-05-04',nationality:'Canada',residence:'India',scope:'Study Visa',description:'Example enquiry',consent:true}));form.append('documents',new Blob(['%PDF-1.4\nmock test content'],{type:'application/pdf'}),'sample.pdf');const res=await request('/query-form',{method:'POST',body:form});assert.equal(res.status,201);const result=await res.json();queryId=result.id;const row=records.get(queryId);assert.equal(row.kind,'query');assert.equal(row.answers.nationality,'Canada');assert.equal(row.contact.fullName,'Example Middle Person');assert.equal(row.attachments.length,1);fileId=row.attachments[0].id;assert.equal(row.consent.privacy,true);assert.ok(result.reference.startsWith('SIS-'));});
  await t.test('query form rejects invalid calendar date',async()=>{const form=new FormData();form.set('payload',JSON.stringify({firstName:'Example',lastName:'Person',email:'visitor@example.invalid',phone:'+15145550123',dob:'2024-02-31',consent:true}));const res=await request('/query-form',{method:'POST',body:form});assert.equal(res.status,422);});
  await t.test('query form rejects mislabeled attachment',async()=>{const form=new FormData();form.set('payload',JSON.stringify({firstName:'Example',lastName:'Person',email:'visitor@example.invalid',phone:'+15145550123',dob:'1990-05-04',consent:true}));form.append('documents',new Blob(['wrong bytes'],{type:'application/pdf'}),'bad.pdf');assert.equal((await request('/query-form',{method:'POST',body:form})).status,422);});
  await t.test('all 14 website service identifiers accepted and answer labels persisted',async()=>{const services=['/permanentResidencyCanada','/express-entry','/provincial-nominee-program','/rural-streams','/temporary-to-permanent-residence','/family-sponsorship','/studypermit-si','/workPermit','/visitvisa','/businessvisa','/trp','/temporary-resident-pathway','/refugee-claims-appeals','/detention-reviews'];for(const service of services){const res=await request('/assessments',{method:'POST',body:{service,serviceTitle:'Test service',contact:{fullName:'Test Person',email:'test@example.invalid',phone:'+1 514 555 0123'},answers:{marital:'single'},answerLabels:{marital:'Marital status'},answerDisplay:{marital:'Single (never married)'},result:{outcome:'review',outcomeLabel:'Further assessment required',score:{value:12}},consent:{privacy:true}}});assert.equal(res.status,201,service);const data=await res.json();assessmentId=data.id;assert.equal(records.get(assessmentId).answerDisplay.marital,'Single (never married)');assert.equal(records.get(assessmentId).service,service);}});
  await t.test('admin can read enquiry and document; unauthenticated and unassigned consultant cannot',async()=>{const detail=await request('/admin/assessments/'+queryId,{token:auth});assert.equal(detail.status,200);assert.equal((await detail.json()).answers.scope,'Study Visa');const path=`/admin/assessments/${queryId}/attachments/${fileId}`;assert.equal((await request(path)).status,401);assert.equal((await request(path,{token:consultant})).status,403);const res=await request(path,{token:auth});assert.equal(res.status,200);assert.match(res.headers.get('content-disposition'),/sample.pdf/);assert.match(await res.text(),/^%PDF/);});
  await t.test('blog multipart PUT updates title and retains gallery; POST is rejected',async()=>{const form=new FormData();form.set('title','Updated title');form.set('content','<p>New content</p><script>bad()</script>');form.set('published','false');form.set('keepGallery',JSON.stringify(blog.gallery));const res=await request('/admin/blogs/'+blog.id,{method:'PUT',body:form,token:auth});assert.equal(res.status,200);const data=await res.json();assert.equal(data.title,'Updated title');assert.equal(data.published,false);assert.equal(data.gallery.length,1);assert.ok(!data.content.includes('script'));const bad=await request('/admin/blogs/'+blog.id,{method:'POST',body:form,token:auth});assert.equal(bad.status,404);assert.equal((await request('/admin/blogs/'+blog.id,{method:'PUT',body:form,token:consultant})).status,403);});
  await t.test('testimonial PUT updates review and publication state',async()=>{const form=new FormData();form.set('review','Updated review');form.set('published','false');const res=await request('/admin/testimonials/'+testimonial.id,{method:'PUT',body:form,token:auth});assert.equal(res.status,200);assert.equal((await res.json()).review,'Updated review');assert.equal(testimonial.published,false);});
  await t.test('task is linked to assessment and title edit persists',async()=>{const res=await request('/admin/tasks',{method:'POST',token:auth,body:{assessmentId,title:'Call client'}});assert.equal(res.status,201);const row=await res.json();assert.equal(row.assessment,assessmentId);const patch=await request('/admin/tasks/'+row._id,{method:'PATCH',token:auth,body:{title:'Review client',status:'done'}});assert.equal(patch.status,200);assert.equal((await patch.json()).title,'Review client');});
  await t.test('invalid assessment status rejected and override saved',async()=>{let res=await request('/admin/assessments/'+assessmentId,{method:'PATCH',token:auth,body:{status:'bad-state'}});assert.equal(res.status,422);res=await request('/admin/assessments/'+assessmentId+'/override',{method:'PUT',token:auth,body:{outcome:'eligible',reason:'RCIC test'}});assert.equal(res.status,200);assert.equal((await res.json()).override.outcome,'eligible');});
  await t.test('CRM failure does not remove local lead and is visible to admin',async()=>{await new Promise(resolve=>setImmediate(resolve));const res=await request('/admin/assessments/'+queryId+'/resend-crm',{method:'POST',token:auth,body:{}});assert.equal(res.status,200);const data=await res.json();assert.equal(data.ok,false);assert.equal(data.crm.status,'failed');assert.ok(records.has(queryId));});
  await t.test('Aucwin success posts the lead server-side with API key, empty honeypot and full message; no duplicates', async()=>{
    process.env.AUCWIN_API_KEY='wk_test_key';
    const calls=[];const realFetch=globalThis.fetch;
    const spy=t.mock.method(globalThis,'fetch',async (url,options)=>{const u=String(url);if(u.startsWith(base))return realFetch(url,options);calls.push([u,options]);if(u.includes('aucwinapis'))return Response.json({success:true,id:'lead-123'});throw Error('Unexpected mock upstream URL');});
    try {
      let res=await request('/admin/assessments/'+queryId+'/resend-crm',{method:'POST',token:auth,body:{}});assert.equal(res.status,200);const data=await res.json();assert.equal(data.crm.status,'synced');assert.equal(data.crm.provider,'aucwin');assert.equal(data.crm.leadId,'lead-123');
      const [url,opts]=calls.find(x=>x[0].includes('aucwinapis'));assert.equal(url,'https://aucwinapis.auctech.ca/api/webhooks/website-lead');assert.equal(opts.headers['X-Api-Key'],'wk_test_key');
      const body=JSON.parse(opts.body);assert.equal(body.name,'Example Middle Person');assert.equal(body.email,'visitor@example.invalid');assert.equal(body.phone,'+15145550123');assert.equal(body.website_url,'');assert.match(body.message,/Study Visa/);assert.match(body.message,/Example enquiry/);assert.match(body.message,/SIS-/);
      assert.equal(calls.length,1);
    } finally {spy.mock.restore();delete process.env.AUCWIN_API_KEY;}
  });
});
