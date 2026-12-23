import { supabase } from './supabase-client.js';
import { ROLES, getCurrentProfile } from './auth.js';
const $ = id => document.getElementById(id);
let context, variants = [], threshold = 5, selected = null, busy = false, dirty = false, ready = false;
export const inventoryBusy = () => busy;
export const inventoryPending = () => dirty || busy;
function error(message = '') { $('inventory-error').textContent = message; $('inventory-error').hidden = !message; }
function cell(row, value) { const td = row.insertCell(); td.textContent = value ?? '—'; return td; }
function close() { selected = null; dirty = false; $('inv-adjust').hidden = true; }
function lock(value) { busy = value; for (const el of document.querySelectorAll('#editor-inventory button, #editor-inventory input, #editor-inventory select, #editor-inventory textarea')) el.disabled = value; }
async function admin() { if ((await getCurrentProfile())?.role !== ROLES.ADMIN) throw new Error('Administrator access required.'); }
async function rows(table, columns, filter, order = ['id']) {
    const all = [];
    for (let offset = 0;;offset += 500) {
        let query = supabase.from(table).select(columns);
        if (filter) query = query.eq('product_id', filter);
        for (const key of order) query = query.order(key);
        const {data,error} = await query.range(offset,offset+499);
        if(error) throw error;
        all.push(...data); if(data.length < 500) return all;
    }
}
function render() {
    $('inv-total').textContent = variants.reduce((n,v)=>n+v.stock_quantity,0);
    $('inv-low').textContent = variants.filter(v=>v.is_active && v.stock_quantity>0 && v.stock_quantity<=threshold).length;
    $('inv-out').textContent = variants.filter(v=>v.is_active && v.stock_quantity===0).length;
    const body=$('inv-rows'); body.replaceChildren();
    const term=$('inv-search').value.trim().toLowerCase();
    for(const v of variants.filter(v=>`${v.name} ${v.sku}`.toLowerCase().includes(term))) {
        const row=body.insertRow(); cell(row,v.name); cell(row,v.sku); cell(row,v.stock_quantity);
        cell(row,`${v.is_active?'':'Inactive · '}${v.stock_quantity===0?'Out of stock':v.stock_quantity<=threshold?'Low stock':'In stock'}`);
        const button=document.createElement('button'); button.type='button'; button.className='btn filter-reset'; button.textContent='Adjust';
        button.disabled=busy || !ready || context.getProduct()?.status==='archived';
        button.addEventListener('click',()=>{if(dirty&&!confirm('Discard unsaved adjustment?'))return; selected=v; dirty=false; $('inv-title').textContent=`Adjust stock — ${v.name} (${v.sku})`; $('inv-mode').value='receive'; $('inv-qty').value=''; $('inv-reason').value=''; $('inv-adjust').hidden=false; preview(); $('inv-qty').focus();}); cell(row,'').append(button);
    }
    if(!body.rows.length) cell(body.insertRow(),'No matching variants').colSpan=5;
}
async function load() {
    ready=false; close(); error(); $('inventory-body').hidden=true;
    const product=context.getProduct();
    if(!product?.id){$('inventory-notice').textContent='Save the product before managing stock.';return;}
    $('inventory-notice').textContent='Loading inventory…'; lock(true);
    try {
        await admin();
        const [vs, links, values, settings] = await Promise.all([
            rows('product_variants','id,sku,stock_quantity,is_active',product.id),
            rows('variant_option_values','variant_id,option_id,option_value_id',product.id,['variant_id','option_id']),
            rows('option_values','id,value',null),
            supabase.from('business_settings').select('low_stock_threshold').eq('id',1).single()
        ]);
        if(settings.error) throw settings.error; threshold=settings.data.low_stock_threshold;
        const names=new Map(values.map(v=>[v.id,v.value]));
        variants=vs.map(v=>({...v,name:links.filter(l=>l.variant_id===v.id).map(l=>names.get(l.option_value_id)??'Unknown').join(' / ')||'Standard'})).sort((a,b)=>a.name.localeCompare(b.name));
        const history=[];
        // Chunk variant IDs to keep the request URL small; merge latest rows.
        for(let i=0;i<vs.length;i+=50){const {data,error}=await supabase.from('stock_movements').select('id,variant_id,created_at,movement_type,reason,quantity_change,stock_before,stock_after,performed_by').in('variant_id',vs.slice(i,i+50).map(v=>v.id)).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(50);if(error)throw error;history.push(...data);}
        const body=$('inv-history');body.replaceChildren();
        for(const m of history.sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||b.id.localeCompare(a.id)).slice(0,50)){
            const row=body.insertRow(),v=variants.find(v=>v.id===m.variant_id);cell(row,new Date(m.created_at).toLocaleString('en-GB'));cell(row,`${v?.name??''} / ${v?.sku??''}`);cell(row,m.movement_type.replaceAll('_',' '));cell(row,m.reason);cell(row,`${m.quantity_change>0?'+':''}${m.quantity_change}`);cell(row,m.stock_before);cell(row,m.stock_after);cell(row,m.performed_by);
        }
        if(!body.rows.length)cell(body.insertRow(),'No stock movements yet').colSpan=8;
        ready=true; $('inventory-body').hidden=false; $('inventory-notice').textContent=`Low stock threshold: ${threshold}. ${product.status==='archived'?'Archived product — read only.':''}`;
    }catch(e){error(e.message??'Unable to load inventory.');$('inventory-notice').textContent='Inventory unavailable. Reopen the tab to retry.';}
    finally{lock(false);render();}
}
function adjustment(){const raw=$('inv-qty').value, q=Number(raw), mode=$('inv-mode').value, reason=$('inv-reason').value.trim(), before=selected?.stock_quantity??0;const after=mode==='receive'?before+q:mode==='remove'?before-q:q;return {q,mode,reason,before,after,valid:raw!==''&&Number.isInteger(q)&&q>=0&&q<=2147483647&&after>=0&&after<=2147483647&&after!==before&&reason.length>0&&reason.length<=500};}
function preview(){const a=adjustment();$('inv-preview').textContent=`Before: ${a.before} | Change: ${a.after-a.before} | After: ${a.after}${a.valid?'':' — Enter a valid quantity and reason.'}`;$('inv-save').disabled=busy||!ready||!a.valid;}
async function save(){if(busy||!ready||!selected)return;const a=adjustment();if(!a.valid)return;error();if(!context.canWrite()){error('Save general product changes and finish pending variant edits first.');return;}if(!confirm(`Confirm stock change from ${a.before} to ${a.after}?`))return;lock(true);let attempted=false;try{await admin();attempted=true;const {data,error}=await supabase.rpc('manage_variant_stock',{p_variant_id:selected.id,p_mode:a.mode,p_quantity:a.q,p_expected_stock:a.before,p_reason:a.reason});if(error)throw error;if(!data?.success)throw new Error('Adjustment could not be confirmed.');document.dispatchEvent(new Event('justfit:inventory-changed'));lock(false);await load();if(ready)$('inventory-notice').textContent=`Stock adjustment saved: ${data.stock_before} → ${data.stock_after}.`;}catch(e){lock(false);if(attempted){ready=false;close();render();document.dispatchEvent(new Event('justfit:inventory-changed'));}error(`${e.message??'Adjustment failed.'}${attempted?' Refresh inventory before retrying; check movement history.':''}`);}finally{lock(false);render();if(selected)preview();}}
export function openInventory(){if(busy)return;if(dirty)return;return load();}
export function initInventory(ctx){context=ctx;$('inv-search').addEventListener('input',render);$('inv-refresh').addEventListener('click',()=>{if(!busy&&(!dirty||confirm('Discard unsaved adjustment?')))load();});$('inv-cancel').addEventListener('click',()=>{if(!busy&&(!dirty||confirm('Discard unsaved adjustment?')))close();});for(const id of ['inv-mode','inv-qty','inv-reason'])$(id).addEventListener('input',()=>{dirty=true;preview();});$('inv-save').addEventListener('click',save);}
