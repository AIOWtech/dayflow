import { Router } from "express";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireUser, createUserDb } from "./auth.js";
import { createTask, updateTask, addEvent } from "./supabase-store.js";
import { executeTask } from "./executor.js";

const router = Router();
const dbFor = req => createUserDb(req.accessToken);
const fail = result => { if (result.error) throw new Error(result.error.message); return result.data; };
const admin = () => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Automation service is not configured.");
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession:false, autoRefreshToken:false } });
};
const ScheduleInput = z.object({
  workflowId: z.string().uuid(),
  repeatInterval: z.enum(["once","daily","weekly"]),
  nextRunAt: z.string().datetime(),
  timezone: z.string().trim().min(1).max(80).default("UTC")
});

router.get("/schedules", requireUser, async (req,res) => {
  try {
    const rows = fail(await dbFor(req).from("scheduled_workflows")
      .select("id,workflow_id,repeat_interval,timezone,next_run_at,last_run_at,active,created_at,workflow_templates(name,description,mode)")
      .eq("user_id",req.user.id).order("next_run_at",{ascending:true}));
    res.json(rows || []);
  } catch (error) { console.error("Schedules:",error.message); res.status(500).json({error:"Could not load schedules. Apply migration 005."}); }
});

router.post("/schedules", requireUser, async (req,res) => {
  const parsed = ScheduleInput.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:parsed.error.issues[0]?.message || "Invalid schedule."});
  try {
    const db = dbFor(req);
    const workflow = fail(await db.from("workflow_templates").select("id,workspace_id").eq("id",parsed.data.workflowId).eq("created_by",req.user.id).maybeSingle());
    if (!workflow) return res.status(404).json({error:"Workflow not found."});
    const runAt = new Date(parsed.data.nextRunAt);
    if (runAt.getTime() < Date.now() - 60000) return res.status(400).json({error:"Choose a future run time."});
    const row = fail(await db.from("scheduled_workflows").insert({
      workspace_id:workflow.workspace_id,user_id:req.user.id,workflow_id:workflow.id,
      repeat_interval:parsed.data.repeatInterval,timezone:parsed.data.timezone,next_run_at:runAt.toISOString()
    }).select("id,workflow_id,repeat_interval,timezone,next_run_at,last_run_at,active,created_at").single());
    res.status(201).json(row);
  } catch (error) { console.error("Create schedule:",error.message); res.status(500).json({error:"Could not create schedule."}); }
});

router.patch("/schedules/:id", requireUser, async (req,res) => {
  const parsed = z.object({active:z.boolean()}).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Invalid schedule update."});
  try {
    const row = fail(await dbFor(req).from("scheduled_workflows").update({active:parsed.data.active,updated_at:new Date().toISOString()})
      .eq("id",req.params.id).eq("user_id",req.user.id).select("id,active").maybeSingle());
    if (!row) return res.status(404).json({error:"Schedule not found."});
    res.json(row);
  } catch { res.status(500).json({error:"Could not update schedule."}); }
});

router.delete("/schedules/:id", requireUser, async (req,res) => {
  try {
    const row = fail(await dbFor(req).from("scheduled_workflows").delete().eq("id",req.params.id).eq("user_id",req.user.id).select("id").maybeSingle());
    if (!row) return res.status(404).json({error:"Schedule not found."});
    res.json({deleted:true});
  } catch { res.status(500).json({error:"Could not delete schedule."}); }
});

router.get("/tasks/:id/dependencies", requireUser, async (req,res) => {
  try {
    const rows = fail(await dbFor(req).from("task_dependencies")
      .select("id,task_id,depends_on_task_id,created_at,prerequisite:tasks!task_dependencies_depends_on_task_id_fkey(id,title,status)")
      .eq("task_id",req.params.id).eq("user_id",req.user.id));
    res.json(rows || []);
  } catch { res.status(500).json({error:"Could not load task dependencies."}); }
});

router.post("/tasks/:id/dependencies", requireUser, async (req,res) => {
  const parsed = z.object({dependsOnTaskId:z.string().uuid()}).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({error:"Choose a valid prerequisite task."});
  try {
    const db = dbFor(req);
    const ids = [req.params.id,parsed.data.dependsOnTaskId];
    if (ids[0] === ids[1]) return res.status(400).json({error:"A task cannot depend on itself."});
    const tasks = fail(await db.from("tasks").select("id,workspace_id").in("id",ids).eq("created_by",req.user.id));
    if (!tasks || tasks.length !== 2 || tasks[0].workspace_id !== tasks[1].workspace_id) return res.status(404).json({error:"Both tasks must belong to your same workspace."});
    const edges = fail(await db.from("task_dependencies").select("task_id,depends_on_task_id").eq("user_id",req.user.id));
    const graph = new Map();
    for (const edge of edges || []) graph.set(edge.task_id,[...(graph.get(edge.task_id)||[]),edge.depends_on_task_id]);
    const stack = [parsed.data.dependsOnTaskId], seen = new Set();
    while (stack.length) {
      const current = stack.pop();
      if (current === req.params.id) return res.status(409).json({error:"That dependency would create a cycle."});
      if (seen.has(current)) continue;
      seen.add(current);
      stack.push(...(graph.get(current)||[]));
    }
    const row = fail(await db.from("task_dependencies").insert({
      workspace_id:tasks[0].workspace_id,user_id:req.user.id,task_id:req.params.id,depends_on_task_id:parsed.data.dependsOnTaskId
    }).select("id,task_id,depends_on_task_id").single());
    res.status(201).json(row);
  } catch (error) { console.error("Add dependency:",error.message); res.status(500).json({error:"Could not add this dependency."}); }
});

router.delete("/tasks/:id/dependencies/:dependencyId", requireUser, async (req,res) => {
  try {
    const row = fail(await dbFor(req).from("task_dependencies").delete().eq("id",req.params.dependencyId).eq("task_id",req.params.id).eq("user_id",req.user.id).select("id").maybeSingle());
    if (!row) return res.status(404).json({error:"Dependency not found."});
    res.json({deleted:true});
  } catch { res.status(500).json({error:"Could not remove dependency."}); }
});

router.get("/usage", requireUser, async (req,res) => {
  try {
    const rows = fail(await dbFor(req).from("tasks").select("id,status,created_at,mode").eq("created_by",req.user.id));
    const tasks = rows || [];
    const counts = tasks.reduce((acc,task) => { acc.total++; acc[task.status]=(acc[task.status]||0)+1; acc.modes[task.mode]=(acc.modes[task.mode]||0)+1; return acc; },{total:0,modes:{}});
    res.json({...counts,periodStart:new Date(Date.now()-30*86400000).toISOString(),last30Days:tasks.filter(t=>new Date(t.created_at).getTime()>=Date.now()-30*86400000).length});
  } catch { res.status(500).json({error:"Could not load usage analytics."}); }
});

// Vercel Cron calls this endpoint. It never sends emails; email workflows stop at approval.
router.get("/internal/automation/dispatch", async (req,res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({error:"Unauthorized."});
  try {
    const db = admin();
    const due = fail(await db.from("scheduled_workflows")
      .select("id,user_id,workspace_id,workflow_id,repeat_interval,next_run_at")
      .eq("active",true).lte("next_run_at",new Date().toISOString()).order("next_run_at",{ascending:true}).limit(20));
    const results = [];
    for (const schedule of due || []) {
      const oldRun = schedule.next_run_at;
      const next = schedule.repeat_interval === "once" ? null :
        new Date(new Date(oldRun).getTime() + (schedule.repeat_interval === "daily" ? 86400000 : 7*86400000)).toISOString();
      const claim = await db.from("scheduled_workflows").update({
        active:next !== null,next_run_at:next || oldRun,last_run_at:new Date().toISOString(),updated_at:new Date().toISOString()
      }).eq("id",schedule.id).eq("active",true).eq("next_run_at",oldRun).select("id").maybeSingle();
      if (claim.error || !claim.data) continue;
      try {
        const workflow = fail(await db.from("workflow_templates").select("name,instruction,mode").eq("id",schedule.workflow_id).maybeSingle());
        if (!workflow) throw new Error("Workflow template no longer exists.");
        let task = await createTask(db,schedule.user_id,{instruction:workflow.instruction,mode:workflow.mode});
        task = await updateTask(db,schedule.user_id,task.id,current => {
          current.internalPlan = {summary:`Scheduled run: ${workflow.name}`};
          addEvent(current,"info","Started by a scheduled workflow.");
        });
        const savedInstructions = fail(await db.from("workspace_memories")
          .select("content").eq("user_id", schedule.user_id).eq("category", "instruction")
          .order("updated_at", { ascending: false }).limit(10));
        const customInstructions = (savedInstructions || []).map(item => item.content).join("\\n").slice(0, 6000);
        const output = await executeTask(task, customInstructions);
        task = await updateTask(db,schedule.user_id,task.id,current => {
          current.status = output.status;
          if (output.mode) current.mode = output.mode;
          if (output.plan) current.plan = output.plan;
          if (output.internalPlan) current.internalPlan = output.internalPlan;
          if (output.approval) current.approval = output.approval;
          if (output.result) current.result = output.result;
          addEvent(current,output.status === "awaiting_approval" ? "info" : "success","Scheduled workflow finished its execution step.");
        });
        results.push({scheduleId:schedule.id,taskId:task.id,status:task.status});
      } catch (error) {
        results.push({scheduleId:schedule.id,error:error.message});
      }
    }
    res.json({processed:results.length,results});
  } catch (error) { console.error("Scheduled dispatch:",error.message); res.status(500).json({error:"Scheduled dispatch failed."}); }
});

export default router;
