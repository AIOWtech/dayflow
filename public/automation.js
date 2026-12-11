const automationStyle = document.createElement("style");
automationStyle.textContent = `
#dfAutomationLaunch{border:1px solid #34435e;background:#15233a;color:#dce7ff;border-radius:10px;padding:9px 12px;font-size:11px}
#dfAutomationPanel{position:fixed;inset:0;z-index:1100;background:#050914cc;display:none;align-items:center;justify-content:center;padding:16px}
#dfAutomationPanel.open{display:flex}
#dfAutomationPanel .panel{width:min(900px,100%);max-height:92vh;overflow:auto;background:#101a2c;color:#edf3ff;border:1px solid #34435e;border-radius:16px;padding:20px}
#dfAutomationPanel h2{margin:0 0 12px;font:700 20px Manrope,sans-serif}
#dfAutomationPanel h3{font-size:14px}
#dfAutomationPanel .tabs,#dfAutomationPanel .actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
#dfAutomationPanel button{cursor:pointer;border:1px solid #34435e;background:#1b2a42;color:#eaf0ff;border-radius:8px;padding:8px 11px}
#dfAutomationPanel button.primary{background:#718eff;border:0}
#dfAutomationPanel input,#dfAutomationPanel select{width:100%;padding:10px;background:#0b1424;border:1px solid #34435e;border-radius:8px;color:#fff;margin:6px 0 12px}
#dfAutomationPanel label{display:block;color:#b9c6dc;font-size:12px;margin:8px 0}
#dfAutomationPanel .tab{display:none}#dfAutomationPanel .tab.active{display:block}
#dfAutomationPanel .item{border:1px solid #2c3b55;border-radius:10px;padding:12px;margin:8px 0}
#dfAutomationPanel .muted{font-size:11px;color:#9cabc4;line-height:1.6}
#dfAutomationPanel .grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:620px){#dfAutomationPanel .grid{grid-template-columns:1fr}#dfAutomationPanel .panel{padding:13px}}
`;
const esc = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const $a = id => document.getElementById(id);
let automationReady = false;
function mountAutomation() {
 if (automationReady || !window.Dayflow?.api) return;
 automationReady = true;
 const top = document.querySelector(".top-right");
 if (top) { const b=document.createElement("button");b.id="dfAutomationLaunch";b.textContent="Automation";b.onclick=openAutomation;top.insertBefore(b,$a("topAvatar")); }
 const wrap=document.createElement("div");wrap.id="dfAutomationPanel";
 wrap.innerHTML=`<section class="panel" role="dialog" aria-modal="true" aria-labelledby="dfAutomationTitle">
 <header style="display:flex;justify-content:space-between;align-items:center"><div><small>DAYFLOW AUTOMATION</small><h2 id="dfAutomationTitle">Automation centre</h2></div><button id="dfAutomationClose">Close ×</button></header>
 <nav class="tabs"><button data-atab="schedules">Scheduled workflows</button><button data-atab="dependencies">Task dependencies</button><button data-atab="usage">Usage insights</button></nav>
 <section class="tab active" id="df-tab-schedules"><p class="muted">Run saved workflow templates once, daily, or weekly. The current Hobby deployment checks due schedules once per day (UTC), so dispatch may be delayed until the next daily check. Email workflows still require your explicit approval before sending.</p>
 <div class="grid"><label>Workflow template<select id="dfScheduleWorkflow"></select></label><label>Repeat<select id="dfScheduleRepeat"><option value="once">Once</option><option value="daily">Daily</option><option value="weekly">Weekly</option></select></label></div>
 <div class="grid"><label>First run<input id="dfScheduleAt" type="datetime-local"></label><label>Timezone<input id="dfScheduleZone" readonly></label></div>
 <div class="actions"><button class="primary" id="dfScheduleCreate">Create schedule</button><button id="dfScheduleRefresh">Refresh</button></div><div id="dfScheduleList" class="muted">Loading…</div></section>
 <section class="tab" id="df-tab-dependencies"><p class="muted">A task cannot be run until every prerequisite is completed. Dayflow blocks circular dependencies.</p>
 <label>Task that must wait<select id="dfDependentTask"></select></label><label>Prerequisite task<select id="dfPrerequisiteTask"></select></label>
 <div class="actions"><button class="primary" id="dfDependencyAdd">Add dependency</button><button id="dfDependencyRefresh">Refresh</button></div><div id="dfDependencyList" class="muted"></div></section>
 <section class="tab" id="df-tab-usage"><p class="muted">Workspace activity counts for your account. These are usage metrics, not billing charges.</p><div id="dfUsageMetrics" class="grid">Loading…</div></section>
 </section>`;
 document.body.append(wrap);
 $a("dfAutomationClose").onclick=closeAutomation;
 wrap.addEventListener("click",e=>{if(e.target===wrap)closeAutomation()});
 wrap.querySelectorAll("[data-atab]").forEach(b=>b.onclick=()=>switchAutomationTab(b.dataset.atab));
 $a("dfScheduleCreate").onclick=createSchedule;
 $a("dfScheduleRefresh").onclick=loadSchedules;
 $a("dfDependencyAdd").onclick=addDependency;
 $a("dfDependencyRefresh").onclick=loadDependencies;
 window.addEventListener("dayflow:ready",()=>{if(!automationReady)mountAutomation()});
}
function openAutomation(){ $a("dfAutomationPanel").classList.add("open"); refreshAutomation(); }
function closeAutomation(){ $a("dfAutomationPanel").classList.remove("open"); }
function switchAutomationTab(tab){document.querySelectorAll("#dfAutomationPanel .tab").forEach(x=>x.classList.toggle("active",x.id==="df-tab-"+tab));if(tab==="usage")loadUsage();if(tab==="dependencies")loadDependencies();}
async function refreshAutomation(){await Promise.allSettled([loadWorkflows(),loadTasks(),loadSchedules(),loadUsage()]);}
let workflowRows=[],taskRows=[];
async function loadWorkflows(){workflowRows=await window.Dayflow.api("/api/workflows");$a("dfScheduleWorkflow").innerHTML=workflowRows.map(w=>`<option value="${esc(w.id)}">${esc(w.name)}</option>`).join("")||'<option value="">No saved workflows</option>';}
async function loadTasks(){taskRows=await window.Dayflow.api("/api/tasks");const opts=taskRows.map(t=>`<option value="${esc(t.id)}">${esc((t.instruction||"Task").slice(0,64))} · ${esc(t.status)}</option>`).join("")||'<option value="">No tasks</option>';$a("dfDependentTask").innerHTML=opts;$a("dfPrerequisiteTask").innerHTML=opts;}
async function loadSchedules(){const rows=await window.Dayflow.api("/api/schedules");$a("dfScheduleList").innerHTML=rows.length?rows.map(r=>`<article class="item"><b>${esc(r.workflow_templates?.name||"Saved workflow")}</b><p class="muted">${esc(r.repeat_interval)} · ${r.active?"Active":"Paused"} · Next: ${new Date(r.next_run_at).toLocaleString()}</p><div class="actions"><button data-toggle="${esc(r.id)}" data-active="${!r.active}">${r.active?"Pause":"Resume"}</button><button data-delete="${esc(r.id)}">Delete</button></div></article>`).join(""):'<p class="muted">No schedules yet. Save a workflow first, then schedule it here.</p>';
 $a("dfScheduleList").querySelectorAll("[data-toggle]").forEach(b=>b.onclick=async()=>{await window.Dayflow.api("/api/schedules/"+b.dataset.toggle,{method:"PATCH",body:JSON.stringify({active:b.dataset.active==="true"})});loadSchedules()});
 $a("dfScheduleList").querySelectorAll("[data-delete]").forEach(b=>b.onclick=async()=>{await window.Dayflow.api("/api/schedules/"+b.dataset.delete,{method:"DELETE"});loadSchedules()});}
async function createSchedule(){try{const at=new Date($a("dfScheduleAt").value);if(!Number.isFinite(at.getTime()))throw Error("Choose the first run time.");await window.Dayflow.api("/api/schedules",{method:"POST",body:JSON.stringify({workflowId:$a("dfScheduleWorkflow").value,repeatInterval:$a("dfScheduleRepeat").value,nextRunAt:at.toISOString(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC"})});$a("dfScheduleAt").value="";await loadSchedules()}catch(e){alert(e.message)}}
async function loadDependencies(){await loadTasks();const id=$a("dfDependentTask").value;if(!id){$a("dfDependencyList").textContent="Create tasks first.";return;}const rows=await window.Dayflow.api("/api/tasks/"+id+"/dependencies");$a("dfDependencyList").innerHTML=rows.length?rows.map(r=>`<article class="item">${esc(r.prerequisite?.title||r.prerequisite?.id||r.depends_on_task_id)} · ${esc(r.prerequisite?.status||"")}</article>`).join(""):'<p class="muted">No prerequisites for this task.</p>';}
async function addDependency(){try{await window.Dayflow.api("/api/tasks/"+$a("dfDependentTask").value+"/dependencies",{method:"POST",body:JSON.stringify({dependsOnTaskId:$a("dfPrerequisiteTask").value})});await loadDependencies()}catch(e){alert(e.message)}}
async function loadUsage(){const u=await window.Dayflow.api("/api/usage");const cards=[["Total tasks",u.total],["Last 30 days",u.last30Days],["Completed",u.completed||0],["Failed",u.failed||0],["Awaiting approval",u.awaiting_approval||0]];$a("dfUsageMetrics").innerHTML=cards.map(([k,v])=>`<article class="item"><small class="muted">${esc(k)}</small><h2>${esc(v)}</h2></article>`).join("")}
const zone=$a("dfScheduleZone");if(zone)zone.value=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";
mountAutomation();
