import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { z } from 'zod';
import { emptyEntry, baseSettings, pageNumber, type Kind, type OfficeData, type Section, type Entry } from './model';
export const tables = {clienti:'clients',lavori:'jobs',listino:'price_items',agenda:'appointments',fatture:'invoices',email:'email_drafts'} as const;
const rowSchema=z.object({id:z.string(),name:z.string().optional(),title:z.string().optional(),subject:z.string().optional(),address:z.string().optional(),client_name:z.string().optional(),supplier:z.string().optional(),recipient:z.string().optional(),amount:z.coerce.number().optional(),price:z.coerce.number().optional(),due_date:z.string().nullable().optional(),appointment_date:z.string().nullable().optional(),status:z.string().optional(),category:z.string().optional(),notes:z.string().optional(),body:z.string().optional(),phone:z.string().optional(),email:z.string().optional(),appointment_time:z.string().optional(),location:z.string().optional()});
export async function readOffice(db:SupabaseClient<Database>,userId:string,section:Section,q='',page=1):Promise<OfficeData>{
 let total=0;
 async function read(kind:Kind):Promise<Entry[]>{
  const filter=section===kind?q:'';const offset=section===kind?(pageNumber(page)-1)*30:0;let rows:Entry[]=[];
  while(rows.length<30){
   let query=db.from(tables[kind]).select('*',{count:'exact'}).eq('user_id',userId).order('created_at',{ascending:false}).order('id').range(offset+rows.length,offset+29);
   if(filter) query=query.ilike(kind==='clienti'?'name':kind==='email'?'subject':'title',`%${filter.replace(/[%_]/g,'')}%`);
   const response=await query;
   if(response.error) throw response.error;
   if(section===kind) total=response.count??0;
   const data=response.data??[];
   for(const raw of data){const r=rowSchema.parse(raw);rows.push({...emptyEntry(kind),id:r.id,title:r.name??r.title??r.subject??'',detail:r.address??r.client_name??r.supplier??r.recipient??'',amount:r.amount??r.price??0,date:r.due_date??r.appointment_date??'',status:r.status??emptyEntry(kind).status,category:r.category??'',notes:r.notes??r.body??'',phone:r.phone??'',email:r.email??'',time:r.appointment_time??'09:00',location:r.location??''});}
   if(!data.length || offset+rows.length>=(response.count??0)) break;
  }
  return rows;
 }
 const [clienti,lavori,listino,agenda,fatture,email,summary,skills,settings]=await Promise.all([read('clienti'),read('lavori'),read('listino'),read('agenda'),read('fatture'),read('email'),db.rpc('office_summary'),db.from('assistant_skills').select('assistant_id,content').eq('user_id',userId),db.from('office_settings').select('name,sector,owner_name,email,phone').eq('user_id',userId).maybeSingle()]);
 if(summary.error)throw summary.error;if(skills.error)throw skills.error;if(settings.error)throw settings.error;
 return {items:{clienti,lavori,listino,agenda,fatture,email},summary:z.object({clients:z.number(),jobs:z.number(),quotes:z.number(),receivables:z.number(),overdue:z.number(),today:z.number()}).parse(summary.data),skills:skills.data??[],settings:settings.data??{...baseSettings,owner_name:''},total};
}
