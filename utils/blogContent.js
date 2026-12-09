export const types = ['paragraph','section','banner','notice','facts','cards','list','steps','takeaways','table','html'];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paragraphs = v => String(v || '').split(/\n+/).filter(Boolean).map(x=>`<p>${esc(x)}</p>`).join('');
const lines = v => String(v || '').split('\n').map(x=>x.trim()).filter(Boolean);
export function normalizeBlocks(value) {
  const blocks = typeof value === 'string' ? JSON.parse(value) : value;
  if (!Array.isArray(blocks) || blocks.length > 150) throw new Error('Expected up to 150 content blocks');
  return blocks.map(b => {
    if (!b || !types.includes(b.type)) throw new Error('Invalid content block type');
    const result = {type:b.type};
    for (const k of ['title','body','items','html']) { if (b[k] != null && typeof b[k] !== 'string') throw new Error('Block fields must be strings'); result[k]=b[k] || ''; }
    return result;
  });
}
export function renderBlocks(blocks) {
  return blocks.map(b => {
    if(b.type==='html') return b.html;
    const heading=b.title ? `<h2>${esc(b.title)}</h2>` : '';
    let extra='';
    if(['cards','facts'].includes(b.type)) extra=`<div class="st-blog-grid">${lines(b.items).map(x=>{const [title,...rest]=x.split('|');return `<div class="st-blog-item"><strong>${esc(title.trim())}</strong>${paragraphs(rest.join('|').trim())}</div>`}).join('')}</div>`;
    if(['list','steps','takeaways'].includes(b.type)) {const tag=b.type==='steps'?'ol':'ul';extra=`<${tag}>${lines(b.items).map(x=>`<li>${esc(x)}</li>`).join('')}</${tag}>`;}
    if(b.type==='table') extra=`<table>${lines(b.items).map((x,i)=>{const t=i?'td':'th';return `<tr>${x.split('|').map(c=>`<${t}>${esc(c.trim())}</${t}>`).join('')}</tr>`}).join('')}</table>`;
    return `<section class="st-blog-block st-blog-${b.type}">${heading}${paragraphs(b.body)}${extra}</section>`;
  }).join('\n');
}
