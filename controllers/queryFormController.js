import Assessment from '../models/Assessment.modal.js';
import Counter from '../models/Counter.modal.js';
import { asyncHandler } from '../utils/asynchandler.js';
import { fail } from '../utils/apiError.js';
import { createFollowUpTask } from '../utils/taskHelper.js';
import { syncAucwin } from '../utils/aucwinCrm.js';
import { startMeetingFlow } from '../utils/meetingFlow.js';
import { sendTeam } from '../utils/sendEmail.js';
const scopes = ['Business Program','Skilled Immigration','Family Sponsorship','US Immigrants and Citizens','Other Immigration Issues','Citizenship','Study Visa','Visitor Visa','General Immigration'];
export const createQuery = asyncHandler(async (req,res) => {
  let b; try { b = JSON.parse(req.body.payload); } catch { throw fail(422,'Invalid form data'); }
  if (!b || b.consent !== true) throw fail(422,'Privacy consent required');
  const fields = ['firstName','middleName','lastName','email','phone','dob','nationality','residence','scope','description'];
  const answers = Object.fromEntries(fields.map(k => [k, String(b[k] || '').trim().slice(0, k === "description" ? 10000 : 255)]));
  const {firstName,middleName,lastName,email,phone,dob,scope} = answers;
  if (!firstName || !lastName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\+?[0-9]{7,20}$/.test(phone) || !/^\d{4}-\d{2}-\d{2}$/.test(dob) || !Number.isFinite(Date.parse(dob)) || new Date(dob).toISOString().slice(0,10) !== dob || new Date(dob) > new Date()) throw fail(422,'Valid name, email, phone and date of birth required');
  if (scope && !scopes.includes(scope)) throw fail(422,'Invalid service');
  const attachments = (req.files || []).map(f => {
    const pdf = f.buffer.subarray(0,5).toString() === '%PDF-';
    const jpg = f.buffer[0] === 255 && f.buffer[1] === 216 && f.buffer[2] === 255;
    if (!(pdf && f.mimetype === 'application/pdf') && !(jpg && f.mimetype === 'image/jpeg')) throw fail(422,'Only PDF and JPEG documents are accepted');
    return { name: f.originalname, mime: f.mimetype, size: f.size, data: f.buffer };
  });
  const year = new Date().getUTCFullYear();
  const counter = await Counter.findOneAndUpdate({_id:'assessment-'+year}, {$inc:{seq:1}}, {upsert:true,new:true});
  const a = await Assessment.create({reference:`SIS-${year}-${String(counter.seq).padStart(5,'0')}`, kind:'query', service:'/query-form', serviceTitle:scope || 'General enquiry', contact:{fullName:[firstName,middleName,lastName].filter(Boolean).join(' '),email,phone}, answers, attachments, consent:{privacy:true,acceptedAt:new Date(),privacyVersion:'2026-11'}, source:{page:'/query-form', ...(typeof b.source?.page === "string" ? {url:b.source.page.slice(0,2048)} : {})}, answerLabels:{firstName:'First name',middleName:'Middle name',lastName:'Last name',email:'Email',phone:'Phone',dob:'Date of birth',nationality:'Citizenship',residence:'Country of residence',scope:'Interested service',description:'Additional information'}, consultation:{requested:true,requestedAt:new Date()}, status:'consultation_requested'});
  await Promise.allSettled([createFollowUpTask(a,'Consultation requested',2)]);
  res.status(201).json({id:a.id,reference:a.reference});
  /* The "New assessment" mail to the team is off by default; set NOTIFY_TEAM_NEW_LEAD=true to receive it again. */
  setImmediate(() => Promise.allSettled([syncAucwin(a),...(process.env.NOTIFY_TEAM_NEW_LEAD === 'true' ? [sendTeam(a)] : []),startMeetingFlow(a)]));
});