import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { z } from 'zod';
import { sections, entrySchema, validateStatus, assistantSchema, assistants } from './office/model';

export const getOffice=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).inputValidator(z.object({section:z.enum(sections),q:z.string().max(100).default(''),page:z.number().default(1)})).handler(async({data,context})=>{
 const {readOffice}=await import('./office/data.server');return readOffice(context.supabase,context.userId,data.section,data.q,data.page);
});
export const saveEntry=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({entry:entrySchema,confirmed:z.literal(true)})).handler(async({data,context})=>{
 const e=data.entry;const status=validateStatus(e);const db=context.supabase;const owner={user_id:context.userId};
 const {tables}=await import('./office/data.server');
 let result;
 switch(e.kind){
 case 'clienti': {const row={...owner,name:e.title,address:e.detail,phone:e.phone,email:e.email,notes:e.notes};result=e.id?await db.from('clients').update(row).eq('id',e.id).eq('user_id',context.userId).select('id').single():await db.from('clients').insert(row).select('id').single();break;}
 case 'lavori': {const row={...owner,title:e.title,client_name:e.detail,category:e.category,status,amount:e.amount,due_date:e.date||null,notes:e.notes};result=e.id?await db.from('jobs').update(row).eq('id',e.id).eq('user_id',context.userId).select('id').single():await db.from('jobs').insert(row).select('id').single();break;}
 case 'listino': {const row={...owner,title:e.title,supplier:e.detail,category:e.category,price:e.amount,notes:e.notes};result=e.id?await db.from('price_items').update(row).eq('id',e.id).eq('user_id',context.userId).select('id').single():await db.from('price_items').insert(row).select('id').single();break;}
 case 'agenda': {if(!e.date)throw new Error('Scegli la data dell’appuntamento.');const row={...owner,title:e.title,client_name:e.detail,category:e.category,status,appointment_date:e.date,appointment_time:e.time,location:e.location,notes:e.notes};result=e.id?await db.from('appointments').update(row).eq('id',e.id).eq('user_id',context.userId).select('id').single():await db.from('appointments').insert(row).select('id').single();break;}
 case 'fatture': {const row={...owner,title:e.title,client_name:e.detail,status,amount:e.amount,due_date:e.date||null,notes:e.notes};result=e.id?await db.from('invoices').update(row).eq('id',e.id).eq('user_id',context.userId).select('id').single():await db.from('invoices').insert(row).select('id').single();break;}
 case 'email': {const row={...owner,subject:e.title,recipient:e.detail,body:e.notes};result=e.id?await db.from('email_drafts').update(row).eq('id',e.id).eq('user_id',context.userId).select('id').single():await db.from('email_drafts').insert(row).select('id').single();break;}
 }
 if(result.error){console.error('Office save failed',tables[e.kind],result.error);throw new Error('Non riesco a salvare. Verifica i dati e riprova.');}return result.data;
});
export const deleteEntry=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({kind:z.enum(['clienti','lavori','listino','agenda','fatture','email']),id:z.string().uuid(),confirmed:z.literal(true)})).handler(async({data,context})=>{
 const {tables}=await import('./office/data.server');const {error}=await context.supabase.from(tables[data.kind]).delete().eq('id',data.id).eq('user_id',context.userId);if(error)throw error;return {ok:true};
});
export const saveSkill=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({assistantId:assistantSchema,content:z.string().trim().min(30).max(16000)})).handler(async({data,context})=>{
 const {error}=await context.supabase.from('assistant_skills').upsert({user_id:context.userId,assistant_id:data.assistantId,content:data.content});if(error)throw error;return {ok:true};
});
export const saveSettings=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({name:z.string().trim().min(1).max(80),sector:z.string().trim().min(1).max(200),owner_name:z.string().max(80),email:z.union([z.email(),z.literal('')]),phone:z.string().max(60)})).handler(async({data,context})=>{
 const {error}=await context.supabase.from('office_settings').upsert({...data,user_id:context.userId});if(error)throw error;return {ok:true};
});
export const getMessages=createServerFn({method:'GET'}).middleware([requireSupabaseAuth]).inputValidator(z.object({assistantId:assistantSchema})).handler(async({data,context})=>{
 const {data:messages,error}=await context.supabase.from('office_messages').select('id,role,content,proposal').eq('user_id',context.userId).eq('assistant_id',data.assistantId).order('created_at',{ascending:false}).order('id').limit(40);if(error)throw error;return (messages??[]).reverse();
});
export const askAssistant=createServerFn({method:'POST'}).middleware([requireSupabaseAuth]).inputValidator(z.object({assistantId:assistantSchema,message:z.string().trim().min(1).max(4000)})).handler(async({data,context})=>{
 const {answerOffice}=await import('./office/ai.server');const assistant=assistants.find(a=>a.id===data.assistantId);if(!assistant)throw new Error('Impiegata non trovata.');return answerOffice(context.supabase,context.userId,assistant,data.message);
});
