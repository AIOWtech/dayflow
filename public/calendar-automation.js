const $v=id=>document.getElementById(id);
const escV=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmtV=s=>s?new Date(s).toLocaleString([],{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"—";
const inputV=d=>new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);
const keyV=d=>d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
let month=new Date(),events=[],eventMonth="",eventBusy=false,schedules=[],usage={},automationReady=false,automationBusy=false,prefs={enabled:false,timezone:"UTC"},prefsReady=false,prefsBusy=false;

async function loadEvents(force=false){
 const key=month.getFullYear()+"-"+month.getMonth();
 if(eventBusy||(!force&&eventMonth===key))return;
 eventBusy=true;
 try{
  const from=new Date(month.getFullYear(),month.getMonth(),1).toISOString();
  const to=new Date(month.getFullYear(),month.getMonth()+1,1).toISOString();
  events=await window.Dayflow.api("/api/calendar/events?from="+encodeURIComponent(from)+"&to="+encodeURIComponent(to));
  eventMonth=key;
 }catch(e){eventMonth=key;window.Dayflow.toast(e.message,"error")}
 finally{eventBusy=false;if(window.Dayflow.getPage()==="calendar")window.Dayflow.render()}
}
function calendarPage(){
 const first=new Date(month.getFullYear(),month.getMonth(),1),offset=(first.getDay()+6)%7,start=new Date(month.getFullYear(),month.getMonth(),1-offset);
 const cells=Array.from({length:42},(_,i)=>new Date(start.getFullYear(),start.getMonth(),start.getDate()+i)).map(day=>{
  const k=keyV(day),items=events.filter(e=>keyV(new Date(e.starts_at))===k);
  return '<button type="button" class="calendar-day '+(day.getMonth()!==month.getMonth()?"outside ":"")+(k===keyV(new Date())?"today":"")+'" data-calendar-day="'+k+'"><span class="calendar-day-number">'+day.getDate()+'</span>'+items.slice(0,2).map(e=>'<span class="calendar-event-chip">'+escV(e.title)+'</span>').join("")+(items.length>2?'<small>+'+(items.length-2)+' more</small>':"")+'</button>';
 }).join("");
 const upcoming=events.filter(e=>new Date(e.ends_at)>=new Date()).sort((a,b)=>new Date(a.starts_at)-new Date(b.starts_at));
 const now=new Date();now.setMinutes(0,0,0);now.setHours(now.getHours()+1);const end=new Date(now.getTime()+3600000);
 return '<div class="heading"><div><small class="kicker">✦ DAYFLOW WORKSPACE</small><h1>Calendar</h1><p>Plan your time and keep important events in one place.</p></div><button class="btn secondary" data-calendar-today>Today</button></div>'+
 '<section class="panel calendar-panel"><div class="calendar-toolbar"><div><h2>'+month.toLocaleDateString(undefined,{month:"long",year:"numeric"})+'</h2><p class="muted">Your events and important dates.</p></div><div class="calendar-nav"><button class="btn secondary" data-calendar-prev aria-label="Previous month">←</button><button class="btn secondary" data-calendar-next aria-label="Next month">→</button></div></div>'+
 '<div class="calendar-weekdays">'+["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(d=>'<span>'+d+'</span>').join("")+'</div><div class="calendar-grid">'+cells+'</div></section>'+
 '<div class="calendar-lower"><section class="panel"><div class="panel-head"><div><h3>Upcoming events</h3><p>Your next calendar commitments.</p></div></div>'+
 (upcoming.length?upcoming.map(e=>'<article class="calendar-event-row"><div class="event-date"><b>'+new Date(e.starts_at).toLocaleDateString(undefined,{day:"2-digit"})+'</b><small>'+new Date(e.starts_at).toLocaleDateString(undefined,{month:"short"})+'</small></div><div class="event-info"><b>'+escV(e.title)+'</b><p>'+fmtV(e.starts_at)+' · '+escV(e.location||"No location")+'</p>'+(e.description?'<small>'+escV(e.description)+'</small>':"")+'</div><button class="btn secondary" data-delete-event="'+e.id+'">Delete</button></article>').join(""):'<p class="muted">No events in this month yet. Create one using the form.</p>')+
 '</section><section class="panel"><div class="panel-head"><div><h3>Create an event</h3><p>Add a meeting, deadline or personal reminder.</p></div></div><form id="calendarEventForm" class="calendar-form"><label>Event title<input id="eventTitle" required maxlength="160" placeholder="e.g. Project review"></label><label>Starts<input id="eventStarts" type="datetime-local" required value="'+inputV(now)+'"></label><label>Ends<input id="eventEnds" type="datetime-local" required value="'+inputV(end)+'"></label><label>Location (optional)<input id="eventLocation" maxlength="240" placeholder="Online or venue"></label><label>Notes (optional)<textarea id="eventDescription" maxlength="3000" placeholder="Details and preparation notes"></textarea></label><input id="eventTimezone" type="hidden" value="'+escV(Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC")+'"><button class="btn primary" type="submit">Save event ↗</button></form></section></div>';
}
function wireCalendar(){
 $v("calendarEventForm")?.addEventListener("submit",async e=>{
  e.preventDefault();const b=e.submitter;b.disabled=true;
  try{
   await window.Dayflow.api("/api/calendar/events",{method:"POST",body:JSON.stringify({title:$v("eventTitle").value.trim(),description:$v("eventDescription").value.trim(),location:$v("eventLocation").value.trim(),startsAt:new Date($v("eventStarts").value).toISOString(),endsAt:new Date($v("eventEnds").value).toISOString(),timezone:$v("eventTimezone").value})});
   window.Dayflow.toast("Event saved to your calendar.","success");await loadEvents(true);
  }catch(x){window.Dayflow.toast(x.message,"error")}finally{b.disabled=false}
 });
 $v("calendarEventForm")&&document.querySelectorAll("[data-calendar-prev],[data-calendar-next],[data-calendar-today]").forEach(b=>b.addEventListener("click",()=>{
  if(b.hasAttribute("data-calendar-prev"))month=new Date(month.getFullYear(),month.getMonth()-1,1);
  else if(b.hasAttribute("data-calendar-next"))month=new Date(month.getFullYear(),month.getMonth()+1,1);
  else month=new Date();window.Dayflow.render();
 }));
 document.querySelectorAll("[data-calendar-day]").forEach(b=>b.addEventListener("click",()=>{
  const d=b.dataset.calendarDay,start=new Date(d+"T09:00:00"),end=new Date(d+"T10:00:00");
  $v("eventStarts").value=inputV(start);$v("eventEnds").value=inputV(end);$v("eventTitle").focus();
 }));
 document.querySelectorAll("[data-delete-event]").forEach(b=>b.addEventListener("click",async()=>{
  if(!confirm("Delete this calendar event?"))return;
  try{await window.Dayflow.api("/api/calendar/events/"+b.dataset.deleteEvent,{method:"DELETE"});await loadEvents(true);window.Dayflow.toast("Event deleted.","success")}
  catch(e){window.Dayflow.toast(e.message,"error")}
 }));
 if(!eventBusy&&eventMonth!==month.getFullYear()+"-"+month.getMonth())void loadEvents();
}
function automationPage(){
 const workflows=window.Dayflow.getWorkflows()||[],tasks=window.Dayflow.getTasks()||[];
 const opts=workflows.map(w=>'<option value="'+escV(w.id)+'">'+escV(w.name)+'</option>').join("")||'<option value="">No saved workflows</option>';
 const taskOpts=tasks.map(t=>'<option value="'+escV(t.id)+'">'+escV((t.title||t.instruction||"Task").slice(0,58))+' · '+escV(t.status)+'</option>').join("")||'<option value="">No tasks</option>';
 return '<div class="heading"><div><small class="kicker">✦ DAYFLOW WORKSPACE</small><h1>Automation</h1><p>Manage schedules, task dependencies and workspace activity.</p></div><button class="btn secondary" id="automationRefresh">Refresh</button></div>'+
 '<div class="automation-summary"><article class="stat"><small>Scheduled workflows</small><strong>'+schedules.length+'</strong><span>Saved schedules</span></article><article class="stat"><small>Tasks completed</small><strong>'+(usage.completed||0)+'</strong><span>Across your workspace</span></article><article class="stat"><small>Last 30 days</small><strong>'+(usage.last30Days||0)+'</strong><span>Tasks created</span></article></div>'+
 '<div class="automation-layout"><section class="panel"><div class="panel-head"><div><h3>Scheduled workflows</h3><p>Run saved workflows automatically, once, daily or weekly.</p></div></div>'+
 '<form id="automationScheduleForm" class="automation-form"><label>Workflow template<select id="automationWorkflow">'+opts+'</select></label><div class="automation-form-grid"><label>Repeat<select id="automationRepeat"><option value="once">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label><label>First run<input id="automationAt" type="datetime-local" required></label></div><p class="muted">On the current Vercel Hobby schedule, due workflows are checked once daily. This is not an exact-time scheduler.</p><button class="btn primary" type="submit" '+(workflows.length?"":"disabled")+'>Create schedule ↗</button></form>'+
 '<div class="automation-list">'+(schedules.length?schedules.map(s=>'<article class="automation-row"><div><b>'+escV(s.workflow_templates?.name||"Saved workflow")+'</b><p>'+escV(s.repeat_interval)+' · '+(s.active?"Active":"Paused")+' · Next: '+fmtV(s.next_run_at)+'</p></div><div class="automation-actions"><button class="btn secondary" data-schedule-toggle="'+s.id+'" data-active="'+(!s.active)+'">'+(s.active?"Pause":"Resume")+'</button><button class="btn secondary" data-schedule-delete="'+s.id+'">Delete</button></div></article>').join(""):'<p class="muted">No scheduled workflows yet. Save a workflow first, then schedule it here.</p>')+'</div></section>'+
 '<section class="panel"><div class="panel-head"><div><h3>Task dependencies</h3><p>Hold a task until its prerequisite is completed.</p></div></div><form id="automationDependencyForm" class="automation-form"><label>Task that must wait<select id="automationDependentTask">'+taskOpts+'</select></label><label>Prerequisite task<select id="automationPrerequisiteTask">'+taskOpts+'</select></label><button class="btn primary" type="submit" '+(tasks.length<2?"disabled":"")+'>Add prerequisite ↗</button></form><div id="automationDependencyList" class="automation-list"><p class="muted">Select a task to view its prerequisites.</p></div></section>'+
 '<section class="panel automation-usage"><div class="panel-head"><div><h3>Usage insights</h3><p>Activity in your Dayflow workspace.</p></div></div><div class="usage-grid">'+[["Total tasks",usage.total||0],["Completed",usage.completed||0],["Failed",usage.failed||0],["Awaiting approval",usage.awaiting_approval||0],["Last 30 days",usage.last30Days||0]].map(x=>'<div class="usage-item"><small>'+x[0]+'</small><b>'+x[1]+'</b></div>').join("")+'</div></section></div>';
}
async function loadAutomation(force=false){
 if(automationBusy||(!force&&automationReady))return;automationBusy=true;
 try{const r=await Promise.all([window.Dayflow.api("/api/schedules"),window.Dayflow.api("/api/usage")]);schedules=r[0];usage=r[1];automationReady=true}
 catch(e){automationReady=true;window.Dayflow.toast(e.message,"error")}
 finally{automationBusy=false;if(window.Dayflow.getPage()==="automation")window.Dayflow.render()}
}
async function loadDependencies(){
 const id=$v("automationDependentTask")?.value;
 if(!id){$v("automationDependencyList").innerHTML='<p class="muted">Create a task to add prerequisites.</p>';return}
 try{
  const rows=await window.Dayflow.api("/api/tasks/"+id+"/dependencies");
  $v("automationDependencyList").innerHTML=rows.length?rows.map(r=>'<article class="automation-row"><div><b>'+escV(r.prerequisite?.title||r.prerequisite?.id||r.depends_on_task_id)+'</b><p>'+escV(r.prerequisite?.status||"")+'</p></div><button class="btn secondary" data-remove-dependency="'+r.id+'">Remove</button></article>').join(""):'<p class="muted">This task has no prerequisites.</p>';
  document.querySelectorAll("[data-remove-dependency]").forEach(b=>b.onclick=async()=>{try{await window.Dayflow.api("/api/tasks/"+id+"/dependencies/"+b.dataset.removeDependency,{method:"DELETE"});await loadDependencies();window.Dayflow.toast("Prerequisite removed.","success")}catch(e){window.Dayflow.toast(e.message,"error")}});
 }catch(e){$v("automationDependencyList").textContent=e.message}
}
function wireAutomation(){
 $v("automationRefresh")?.addEventListener("click",()=>{automationReady=false;void loadAutomation(true)});
 $v("automationScheduleForm")?.addEventListener("submit",async e=>{
  e.preventDefault();const b=e.submitter;b.disabled=true;
  try{const at=new Date($v("automationAt").value);if(!Number.isFinite(at.getTime()))throw Error("Choose a valid first run time.");
   await window.Dayflow.api("/api/schedules",{method:"POST",body:JSON.stringify({workflowId:$v("automationWorkflow").value,repeatInterval:$v("automationRepeat").value,nextRunAt:at.toISOString(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC"})});
   automationReady=false;await loadAutomation(true);window.Dayflow.toast("Workflow schedule created.","success");
  }catch(x){window.Dayflow.toast(x.message,"error")}finally{b.disabled=false}
 });
 $v("automationDependencyForm")?.addEventListener("submit",async e=>{
  e.preventDefault();try{await window.Dayflow.api("/api/tasks/"+$v("automationDependentTask").value+"/dependencies",{method:"POST",body:JSON.stringify({dependsOnTaskId:$v("automationPrerequisiteTask").value})});await loadDependencies();window.Dayflow.toast("Prerequisite added.","success")}
  catch(x){window.Dayflow.toast(x.message,"error")}
 });
 $v("automationDependentTask")?.addEventListener("change",loadDependencies);
 document.querySelectorAll("[data-schedule-toggle]").forEach(b=>b.onclick=async()=>{try{await window.Dayflow.api("/api/schedules/"+b.dataset.scheduleToggle,{method:"PATCH",body:JSON.stringify({active:b.dataset.active==="true"})});automationReady=false;await loadAutomation(true)}catch(e){window.Dayflow.toast(e.message,"error")}});
 document.querySelectorAll("[data-schedule-delete]").forEach(b=>b.onclick=async()=>{if(!confirm("Delete this schedule?"))return;try{await window.Dayflow.api("/api/schedules/"+b.dataset.scheduleDelete,{method:"DELETE"});automationReady=false;await loadAutomation(true)}catch(e){window.Dayflow.toast(e.message,"error")}});
 if($v("automationAt")){const d=new Date(Date.now()+3600000);d.setMinutes(0,0,0);$v("automationAt").value=inputV(d)}
 if(!automationReady&&!automationBusy)void loadAutomation();
 if($v("automationDependentTask")?.value)void loadDependencies();
}
async function loadReminderPrefs(force=false){
 if(prefsBusy||(!force&&prefsReady))return;prefsBusy=true;
 try{prefs=await window.Dayflow.api("/api/reminders/preferences");prefsReady=true}
 catch(e){prefsReady=true;window.Dayflow.toast(e.message,"error")}
 finally{prefsBusy=false;if(window.Dayflow.getPage()==="settings"&&window.Dayflow.getSettingsTab()==="Email reminders")window.Dayflow.render()}
}
function reminderSettings(){
 return '<h3>Daily email reminders</h3><p class="muted">Get one helpful daily summary with your upcoming calendar events and unfinished tasks. Reminders are optional and can be switched off at any time.</p><div class="callout">'+(prefs.senderReady?"Company sender connected: aiowtechs@gmail.com.":"Company sender setup is pending. Reminders will begin after the Dayflow administrator connects aiowtechs@gmail.com and configures the sender account.")+'</div><div class="setting-row"><div><b>Send daily reminders</b><p>Deliver to '+escV(window.Dayflow.getSession()?.user?.email||"your verified account email")+' from aiowtechs@gmail.com.</p></div><label class="toggle"><input id="dailyReminderEnabled" type="checkbox" '+(prefs.enabled?"checked":"")+'><span></span></label></div><div class="setting-row"><div><b>Timezone</b><p>'+escV(prefs.timezone||Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC")+'</p></div></div><div class="callout">Daily delivery runs around 08:00 UTC (09:00 in Nigeria). Delivery time may vary slightly. You must enable reminders to receive them. You can unsubscribe here at any time.</div><button class="btn primary" id="saveReminderPrefs">Save reminder settings ↗</button>';
}
function wireReminderPrefs(){
 if(!prefsReady)void loadReminderPrefs();
 $v("saveReminderPrefs")?.addEventListener("click",async()=>{
  const b=$v("saveReminderPrefs");b.disabled=true;
  try{prefs=await window.Dayflow.api("/api/reminders/preferences",{method:"PUT",body:JSON.stringify({enabled:$v("dailyReminderEnabled").checked,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC"})});prefsReady=true;window.Dayflow.toast("Email reminder settings saved.","success");window.Dayflow.render()}
  catch(e){window.Dayflow.toast(e.message,"error")}finally{b.disabled=false}
 });
}
window.DayflowViews={calendarPage,wireCalendar,automationPage,wireAutomation,reminderSettings,wireReminderPrefs};
