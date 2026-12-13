import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import type { StoreRecord } from '../types/catalog';

type PayrollSettings = {
  country_code:string; subdivision_code:string; currency:string; timezone:string;
  pay_frequency:'weekly'|'biweekly'|'semimonthly'|'monthly'|'custom';
  custom_period_days:number|null; standard_hours:number; rounding_decimals:number;
  employer_registration:string; tax_configuration:Record<string,unknown>;
  social_security_configuration:Record<string,unknown>; other_statutory_configuration:Record<string,unknown>;
  configuration_effective_from:string|null;
};
type Employee = {id:string;employee_number:string;first_name:string;last_name:string;email:string;phone:string;hire_date:string;department:string;job_title:string;pay_frequency:string;currency:string;base_salary:number;salary_basis:string;status:string};
type Component = {id:string;code:string;name:string;component_type:string;calculation_type:string;default_amount:number;percentage:number;taxable:boolean;subject_to_social_security:boolean;is_recurring:boolean;is_active:boolean;effective_from:string;effective_to:string|null};
const blankSettings:PayrollSettings={country_code:'',subdivision_code:'',currency:'USD',timezone:'UTC',pay_frequency:'monthly',custom_period_days:null,standard_hours:0,rounding_decimals:2,employer_registration:'',tax_configuration:{},social_security_configuration:{},other_statutory_configuration:{},configuration_effective_from:null};
const inputClass='min-h-10 w-full rounded-lg border border-black/15 bg-white px-3 text-sm text-neutral-900';
const labelClass='mb-1 block text-xs font-medium text-neutral-600';
const asJson=(value:Record<string,unknown>)=>JSON.stringify(value,null,2);
export function PayrollDashboard({store,rolePermissions}:{store:StoreRecord;rolePermissions:Record<string,string[]>}){
 const [settings,setSettings]=useState<PayrollSettings>(blankSettings);
 const [employees,setEmployees]=useState<Employee[]>([]);
 const [components,setComponents]=useState<Component[]>([]);
 const [tab,setTab]=useState<'settings'|'employees'|'components'|'runs'>('settings');
 const [isOwner,setIsOwner]=useState(false);const [loading,setLoading]=useState(true);const [saving,setSaving]=useState(false);const [error,setError]=useState('');const [notice,setNotice]=useState('');
 const [employee,setEmployee]=useState({employee_number:'',first_name:'',last_name:'',email:'',phone:'',hire_date:new Date().toISOString().slice(0,10),department:'',job_title:'',pay_frequency:'monthly',currency:'USD',base_salary:'0',salary_basis:'monthly'});
 const [component,setComponent]=useState({code:'',name:'',component_type:'earning',calculation_type:'manual',default_amount:'0',percentage:'0',taxable:false,subject_to_social_security:false,is_recurring:false,effective_from:new Date().toISOString().slice(0,10)});
 const canEdit=isOwner||(rolePermissions.payroll?.includes('edit')??false);
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  const {data:auth}=await supabase.auth.getUser();setIsOwner(Boolean(auth.user&&auth.user.id===store.ownerUid));
  const [s,e,c]=await Promise.all([
   supabase.from('payroll_settings').select('*').eq('store_id',store.id).maybeSingle(),
   supabase.from('payroll_employees').select('*').eq('store_id',store.id).order('last_name'),
   supabase.from('payroll_components').select('*').eq('store_id',store.id).order('code')
  ]);
  if(s.error||e.error||c.error){setError(s.error?.message||e.error?.message||c.error?.message||'No se pudieron cargar las planillas.');}
  else {setSettings({...blankSettings,...(s.data||{}),tax_configuration:(s.data?.tax_configuration||{}) as Record<string,unknown>,social_security_configuration:(s.data?.social_security_configuration||{}) as Record<string,unknown>,other_statutory_configuration:(s.data?.other_statutory_configuration||{}) as Record<string,unknown>});setEmployees((e.data||[]) as Employee[]);setComponents((c.data||[]) as Component[]);}
  setLoading(false);
 },[store.id]);
 useEffect(()=>{void load();},[load]);
 const saveSettings=async()=>{
  setSaving(true);setError('');setNotice('');
  const {data:auth}=await supabase.auth.getUser();
  if(!auth.user){setError('Inicia sesión para guardar la configuración.');setSaving(false);return;}
  const {error:e}=await supabase.from('payroll_settings').upsert({...settings,store_id:store.id,owner_uid:store.ownerUid,updated_at:new Date().toISOString()},{onConflict:'store_id'});
  if(e)setError(e.message);else setNotice('Configuración de planillas guardada para esta empresa.');
  setSaving(false);
 };
 const addEmployee=async()=>{
  setSaving(true);setError('');setNotice('');
  const {error:e}=await supabase.from('payroll_employees').insert({...employee,store_id:store.id,owner_uid:store.ownerUid,base_salary:Number(employee.base_salary),status:'active'});
  if(e)setError(e.message);else{setEmployee({...employee,employee_number:'',first_name:'',last_name:'',email:'',phone:'',department:'',job_title:'',base_salary:'0'});setNotice('Empleado agregado.');await load();}
  setSaving(false);
 };
 const addComponent=async()=>{
  setSaving(true);setError('');setNotice('');
  const {error:e}=await supabase.from('payroll_components').insert({...component,store_id:store.id,owner_uid:store.ownerUid,default_amount:Number(component.default_amount),percentage:Number(component.percentage)});
  if(e)setError(e.message);else{setComponent({...component,code:'',name:'',default_amount:'0',percentage:'0'});setNotice('Concepto de planilla agregado.');await load();}
  setSaving(false);
 };
 const updateEmployeeStatus=async(id:string,status:string)=>{
  const {error:e}=await supabase.from('payroll_employees').update({status,updated_at:new Date().toISOString()}).eq('id',id).eq('store_id',store.id);
  if(e)setError(e.message);else await load();
 };
 const updateComponentStatus=async(id:string,is_active:boolean)=>{
  const {error:e}=await supabase.from('payroll_components').update({is_active,updated_at:new Date().toISOString()}).eq('id',id).eq('store_id',store.id);
  if(e)setError(e.message);else await load();
 };
 if(loading)return <div className="rounded-xl border bg-white p-8 text-center text-sm">Cargando módulo de nóminas y planillas…</div>;
 return <section className="space-y-4">
  <header className="rounded-xl border bg-white p-4"><p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Gestión de personal</p><h2 className="text-xl font-semibold">Nóminas y planillas</h2><p className="mt-1 text-sm text-neutral-600">Configuración independiente de {store.storeName}. No se aplican tasas ni reglas laborales universales por defecto.</p></header>
  <nav className="flex flex-wrap gap-2 rounded-xl border bg-white p-2">{([['settings','Configuración'],['employees','Empleados'],['components','Conceptos'],['runs','Períodos y planillas']] as const).map(([key,name])=><button key={key} onClick={()=>setTab(key)} className={'min-h-10 rounded-lg px-3 text-xs font-semibold '+(tab===key?'bg-neutral-900 text-white':'text-neutral-700 hover:bg-neutral-100')}>{name}</button>)}</nav>
  {error&&<p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
  {notice&&<p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
  {tab==='settings'&&<div className="space-y-4 rounded-xl border bg-white p-4">
   <div><h3 className="font-semibold">Jurisdicción y calendario</h3><p className="text-xs text-neutral-500">Selecciona el país y completa los parámetros laborales y fiscales confirmados por la empresa o su asesoría local.</p></div>
   <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    <label><span className={labelClass}>País (código ISO)</span><input className={inputClass} maxLength={2} placeholder="NI, CR, PA, US…" value={settings.country_code} onChange={e=>setSettings({...settings,country_code:e.target.value.toUpperCase()})}/></label>
    <label><span className={labelClass}>Estado / provincia / región</span><input className={inputClass} value={settings.subdivision_code} onChange={e=>setSettings({...settings,subdivision_code:e.target.value})}/></label>
    <label><span className={labelClass}>Moneda ISO</span><input className={inputClass} maxLength={3} value={settings.currency} onChange={e=>setSettings({...settings,currency:e.target.value.toUpperCase()})}/></label>
    <label><span className={labelClass}>Zona horaria</span><input className={inputClass} placeholder="America/Managua" value={settings.timezone} onChange={e=>setSettings({...settings,timezone:e.target.value})}/></label>
    <label><span className={labelClass}>Frecuencia de pago</span><select className={inputClass} value={settings.pay_frequency} onChange={e=>setSettings({...settings,pay_frequency:e.target.value as PayrollSettings['pay_frequency']})}>{[['weekly','Semanal'],['biweekly','Quincenal (cada 14 días)'],['semimonthly','Dos veces al mes'],['monthly','Mensual'],['custom','Personalizada']].map(([v,n])=><option value={v} key={v}>{n}</option>)}</select></label>
    {settings.pay_frequency==='custom'&&<label><span className={labelClass}>Días por período</span><input className={inputClass} type="number" min="1" max="366" value={settings.custom_period_days??''} onChange={e=>setSettings({...settings,custom_period_days:e.target.value?Number(e.target.value):null})}/></label>}
    <label><span className={labelClass}>Horas ordinarias por período</span><input className={inputClass} type="number" min="0" value={settings.standard_hours} onChange={e=>setSettings({...settings,standard_hours:Number(e.target.value)})}/></label>
    <label><span className={labelClass}>Registro patronal / empleador</span><input className={inputClass} value={settings.employer_registration} onChange={e=>setSettings({...settings,employer_registration:e.target.value})}/></label>
    <label><span className={labelClass}>Vigencia de configuración</span><input className={inputClass} type="date" value={settings.configuration_effective_from||''} onChange={e=>setSettings({...settings,configuration_effective_from:e.target.value||null})}/></label>
   </div>
   <div className="grid gap-3 lg:grid-cols-3">{([['tax_configuration','Impuestos y retenciones'],['social_security_configuration','Seguridad social'],['other_statutory_configuration','Otras reglas legales']] as const).map(([key,name])=><label key={key}><span className={labelClass}>{name} · parámetros JSON</span><textarea className={inputClass+' min-h-36 font-mono text-xs'} value={asJson(settings[key])} onChange={e=>{try{const value=JSON.parse(e.target.value);if(value&&typeof value==='object'&&!Array.isArray(value))setSettings({...settings,[key]:value});}catch{/* conserva la última configuración válida hasta que el JSON esté completo */}}}/></label>)}</div>
   <p className="text-xs text-neutral-500">Los parámetros fiscales y de seguridad social se guardan como configuración propia y versionable de la empresa. WhatsShop no inventa tasas, topes, exenciones ni obligaciones legales.</p>
   {canEdit&&<button disabled={saving} onClick={()=>void saveSettings()} className="min-h-10 rounded-lg bg-neutral-900 px-4 text-sm font-semibold text-white disabled:opacity-50">{saving?'Guardando…':'Guardar configuración'}</button>}
  </div>}
  {tab==='employees'&&<div className="grid gap-4 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)]">
   {canEdit&&<form className="space-y-3 rounded-xl border bg-white p-4" onSubmit={e=>{e.preventDefault();void addEmployee();}}><h3 className="font-semibold">Agregar empleado</h3>
    {([['employee_number','Código de empleado'],['first_name','Nombres'],['last_name','Apellidos'],['email','Correo'],['phone','Teléfono'],['department','Departamento'],['job_title','Cargo']] as const).map(([key,name])=><label key={key}><span className={labelClass}>{name}</span><input className={inputClass} required={['employee_number','first_name','last_name'].includes(key)} value={employee[key]} onChange={e=>setEmployee({...employee,[key]:e.target.value})}/></label>)}
    <div className="grid grid-cols-2 gap-2"><label><span className={labelClass}>Contratación</span><input className={inputClass} type="date" value={employee.hire_date} onChange={e=>setEmployee({...employee,hire_date:e.target.value})}/></label><label><span className={labelClass}>Salario base</span><input className={inputClass} type="number" min="0" step="0.01" value={employee.base_salary} onChange={e=>setEmployee({...employee,base_salary:e.target.value})}/></label></div>
    <div className="grid grid-cols-2 gap-2"><label><span className={labelClass}>Base salarial</span><select className={inputClass} value={employee.salary_basis} onChange={e=>setEmployee({...employee,salary_basis:e.target.value})}>{['hourly','daily','weekly','biweekly','semimonthly','monthly','annual'].map(v=><option key={v} value={v}>{v}</option>)}</select></label><label><span className={labelClass}>Frecuencia</span><select className={inputClass} value={employee.pay_frequency} onChange={e=>setEmployee({...employee,pay_frequency:e.target.value})}>{['weekly','biweekly','semimonthly','monthly','custom'].map(v=><option key={v} value={v}>{v}</option>)}</select></label></div>
    <button disabled={saving} className="min-h-10 w-full rounded-lg bg-neutral-900 px-4 text-sm font-semibold text-white disabled:opacity-50">{saving?'Guardando…':'Guardar empleado'}</button>
   </form>}
   <div className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-4"><h3 className="font-semibold">Personal registrado ({employees.length})</h3></div><div className="divide-y">{employees.map(x=><div key={x.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"><div><p className="font-medium">{x.first_name} {x.last_name} · {x.employee_number}</p><p className="text-xs text-neutral-500">{x.job_title||'Sin cargo'} · {x.department||'Sin departamento'} · {x.currency} {Number(x.base_salary).toFixed(2)} / {x.salary_basis}</p></div><div className="flex items-center gap-2"><span className="text-xs">{x.status}</span>{canEdit&&<button onClick={()=>void updateEmployeeStatus(x.id,x.status==='active'?'on_leave':'active')} className="rounded border px-2 py-1 text-xs">{x.status==='active'?'Poner en pausa':'Activar'}</button>}</div></div>)}{employees.length===0&&<p className="p-5 text-sm text-neutral-500">Todavía no hay empleados registrados.</p>}</div></div>
  </div>}
  {tab==='components'&&<div className="grid gap-4 xl:grid-cols-[minmax(280px,0.8fr)_minmax(0,1.2fr)]">
   {canEdit&&<form className="space-y-3 rounded-xl border bg-white p-4" onSubmit={e=>{e.preventDefault();void addComponent();}}><h3 className="font-semibold">Nuevo concepto</h3>
    <label><span className={labelClass}>Código</span><input className={inputClass} required value={component.code} onChange={e=>setComponent({...component,code:e.target.value.toUpperCase()})}/></label>
    <label><span className={labelClass}>Nombre</span><input className={inputClass} required value={component.name} onChange={e=>setComponent({...component,name:e.target.value})}/></label>
    <div className="grid grid-cols-2 gap-2"><label><span className={labelClass}>Tipo</span><select className={inputClass} value={component.component_type} onChange={e=>setComponent({...component,component_type:e.target.value})}>{[['earning','Percepción'],['deduction','Deducción'],['employer_contribution','Aporte patronal'],['reimbursement','Reembolso']].map(([v,n])=><option value={v} key={v}>{n}</option>)}</select></label><label><span className={labelClass}>Cálculo</span><select className={inputClass} value={component.calculation_type} onChange={e=>setComponent({...component,calculation_type:e.target.value})}>{[['manual','Manual'],['fixed','Monto fijo'],['percentage','Porcentaje'],['hours_times_rate','Horas × tarifa'],['formula','Fórmula configurable']].map(([v,n])=><option value={v} key={v}>{n}</option>)}</select></label></div>
    <div className="grid grid-cols-2 gap-2"><label><span className={labelClass}>Monto predeterminado</span><input className={inputClass} type="number" min="0" step="0.01" value={component.default_amount} onChange={e=>setComponent({...component,default_amount:e.target.value})}/></label><label><span className={labelClass}>Porcentaje</span><input className={inputClass} type="number" min="0" max="100" step="0.00001" value={component.percentage} onChange={e=>setComponent({...component,percentage:e.target.value})}/></label></div>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={component.taxable} onChange={e=>setComponent({...component,taxable:e.target.checked})}/> Sujeto a impuestos</label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={component.subject_to_social_security} onChange={e=>setComponent({...component,subject_to_social_security:e.target.checked})}/> Sujeto a seguridad social</label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={component.is_recurring} onChange={e=>setComponent({...component,is_recurring:e.target.checked})}/> Recurrente en cada período</label>
    <button disabled={saving} className="min-h-10 w-full rounded-lg bg-neutral-900 px-4 text-sm font-semibold text-white disabled:opacity-50">{saving?'Guardando…':'Guardar concepto'}</button>
   </form>}
   <div className="overflow-hidden rounded-xl border bg-white"><div className="border-b p-4"><h3 className="font-semibold">Conceptos de nómina ({components.length})</h3></div><div className="divide-y">{components.map(x=><div key={x.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"><div><p className="font-medium">{x.code} · {x.name}</p><p className="text-xs text-neutral-500">{x.component_type} · {x.calculation_type} · {x.calculation_type==='percentage'?x.percentage+'%':x.default_amount}</p></div>{canEdit&&<button onClick={()=>void updateComponentStatus(x.id,!x.is_active)} className="rounded border px-2 py-1 text-xs">{x.is_active?'Desactivar':'Activar'}</button>}</div>)}{components.length===0&&<p className="p-5 text-sm text-neutral-500">Agrega percepciones, deducciones y aportes patronales según la legislación de tu empresa.</p>}</div></div>
  </div>}
  {tab==='runs'&&<div className="rounded-xl border bg-white p-5"><h3 className="font-semibold">Períodos y planillas</h3><p className="mt-2 text-sm text-neutral-600">La estructura de períodos, nóminas, recibos individuales y desglose de conceptos ya está preparada en la base de datos. Antes de calcular o aprobar una planilla, completa la jurisdicción, los parámetros legales y los conceptos de la empresa. La generación de cálculos, aprobación, pago y contabilización se habilitarán en la siguiente etapa para evitar aplicar reglas fiscales o laborales incorrectas.</p></div>}
 </section>;
}
