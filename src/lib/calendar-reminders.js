import { Router } from "express";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireUser, createUserDb } from "./auth.js";
import { getGoogleConnection, sendGoogleEmail } from "./google-oauth.js";

const router = Router();
const fail = result => { if (result.error) throw new Error(result.error.message); return result.data; };
const admin = () => {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error("Reminder service is not configured.");
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession:false, autoRefreshToken:false } });
};
const EventInput = z.object({
  title:z.string().trim().min(1).max(160),
  description:z.string().trim().max(3000).default(""),
  location:z.string().trim().max(240).default(""),
  startsAt:z.string().datetime(),
  endsAt:z.string().datetime(),
  timezone:z.string().trim().min(1).max(80).default("UTC")
});
const dbFor = req => createUserDb(req.accessToken);

router.get("/calendar/events", requireUser, async (req,res) => {
  try {
    const from = typeof req.query.from === "string" ? req.query.from : new Date().toISOString();
    const to = typeof req.query.to === "string" ? req.query.to : new Date(Date.now()+45*86400000).toISOString();
    const rows = fail(await dbFor(req).from("calendar_events").select("*")
      .eq("user_id",req.user.id).gte("starts_at",from).lt("starts_at",to).order("starts_at",{ascending:true}).limit(250));
    res.json(rows || []);
  } catch (error) {
    console.error("Calendar events:",error.message);
    res.status(500).json({error:"Could not load calendar events. Check that the calendar migration is applied."});
  }
});
router.post("/calendar/events", requireUser, async (req,res) => {
  const parsed=EventInput.safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:parsed.error.issues[0]?.message||"Enter valid event details."});
  if(new Date(parsed.data.endsAt)<=new Date(parsed.data.startsAt))return res.status(400).json({error:"The event end must be after its start."});
  try {
    const row=fail(await dbFor(req).from("calendar_events").insert({
      user_id:req.user.id,title:parsed.data.title,description:parsed.data.description,location:parsed.data.location,
      starts_at:new Date(parsed.data.startsAt).toISOString(),ends_at:new Date(parsed.data.endsAt).toISOString(),timezone:parsed.data.timezone
    }).select("*").single());
    res.status(201).json(row);
  } catch(error) {
    console.error("Create calendar event:",error.message);
    res.status(500).json({error:"Could not save this event."});
  }
});
router.patch("/calendar/events/:id", requireUser, async (req,res) => {
  const parsed=EventInput.partial().safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:"Invalid event update."});
  try {
    const update={...parsed.data};
    if(update.startsAt)update.starts_at=new Date(update.startsAt).toISOString();
    if(update.endsAt)update.ends_at=new Date(update.endsAt).toISOString();
    delete update.startsAt; delete update.endsAt;
    update.updated_at=new Date().toISOString();
    const row=fail(await dbFor(req).from("calendar_events").update(update).eq("id",req.params.id).eq("user_id",req.user.id).select("*").maybeSingle());
    if(!row)return res.status(404).json({error:"Event not found."});
    if(new Date(row.ends_at)<=new Date(row.starts_at))return res.status(400).json({error:"The event end must be after its start."});
    res.json(row);
  } catch(error) {
    console.error("Update calendar event:",error.message);
    res.status(500).json({error:"Could not update this event."});
  }
});
router.delete("/calendar/events/:id", requireUser, async (req,res) => {
  try {
    const row=fail(await dbFor(req).from("calendar_events").delete().eq("id",req.params.id).eq("user_id",req.user.id).select("id").maybeSingle());
    if(!row)return res.status(404).json({error:"Event not found."});
    res.json({deleted:true});
  } catch(error) { res.status(500).json({error:"Could not delete this event."}); }
});

router.get("/reminders/preferences", requireUser, async (req,res) => {
  try {
    const row=fail(await dbFor(req).from("daily_reminder_preferences").select("enabled,timezone,updated_at").eq("user_id",req.user.id).maybeSingle());
    let senderReady=false;
    if(process.env.REMINDER_SENDER_USER_ID) {
      try { const sender=await getGoogleConnection(process.env.REMINDER_SENDER_USER_ID); senderReady=Boolean(sender.connected&&String(sender.email).toLowerCase()==="aiowtechs@gmail.com"); } catch {}
    }
    res.json({...({enabled:false,timezone:"UTC"}),...(row||{}),senderReady});
  } catch(error) {
    console.error("Reminder preferences:",error.message);
    res.status(500).json({error:"Could not load reminder preferences."});
  }
});
router.put("/reminders/preferences", requireUser, async (req,res) => {
  const parsed=z.object({enabled:z.boolean(),timezone:z.string().trim().min(1).max(80)}).safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:"Invalid reminder preferences."});
  if(parsed.data.enabled&&(!req.user.email||!req.user.email_confirmed_at))return res.status(400).json({error:"Verify your account email address before enabling daily reminders."});
  try {
    const row=fail(await dbFor(req).from("daily_reminder_preferences").upsert({
      user_id:req.user.id,enabled:parsed.data.enabled,timezone:parsed.data.timezone,updated_at:new Date().toISOString()
    },{onConflict:"user_id"}).select("enabled,timezone,updated_at").single());
    let senderReady=false;
    if(process.env.REMINDER_SENDER_USER_ID) {
      try { const sender=await getGoogleConnection(process.env.REMINDER_SENDER_USER_ID); senderReady=Boolean(sender.connected&&String(sender.email).toLowerCase()==="aiowtechs@gmail.com"); } catch {}
    }
    res.json({...row,senderReady});
  } catch(error) {
    console.error("Save reminder preferences:",error.message);
    res.status(500).json({error:"Could not save reminder preferences."});
  }
});

function localDateInZone(date, timezone) {
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const part=type=>parts.find(item=>item.type===type)?.value||"";
  return part("year")+"-"+part("month")+"-"+part("day");
}
function safeZone(value) {
  try { new Intl.DateTimeFormat("en",{timeZone:value}); return value; }
  catch { return "UTC"; }
}
function reminderText(userName, events, tasks, timezone) {
  const lines=[
    "Hello "+userName+",",
    "",
    "Here is your Dayflow daily reminder.",
    "",
    "UPCOMING EVENTS"
  ];
  if(events.length) {
    for(const event of events) {
      const when=new Intl.DateTimeFormat("en",{timeZone:timezone,weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(event.starts_at));
      lines.push("- "+event.title+" — "+when+(event.location?" — "+event.location:""));
    }
  } else lines.push("No upcoming calendar events in the next 24 hours.");
  lines.push("","OPEN TASKS");
  if(tasks.length) {
    for(const task of tasks.slice(0,6)) lines.push("- "+String(task.title||task.instruction||"Untitled task").replace(/\s+/g," ").slice(0,110)+" ("+String(task.status||"pending").replaceAll("_"," ")+")"+(task.due_at?" — due "+new Intl.DateTimeFormat("en",{timeZone:timezone,month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(task.due_at)):""));
  } else lines.push("No outstanding tasks. You're all caught up.");
  lines.push("","Open your workspace: https://dayflow-six-lilac.vercel.app/","",
    "You are receiving this reminder because daily reminders are enabled in your Dayflow settings.",
    "To stop these emails, open Dayflow → Settings → Email reminders and switch them off.",
    "— The Dayflow team");
  return lines.join("\n");
}

router.get("/internal/reminders/dispatch", async (req,res) => {
  const secret=process.env.CRON_SECRET;
  if(!secret||req.headers.authorization!==`Bearer ${secret}`)return res.status(401).json({error:"Unauthorized."});
  const senderUserId=process.env.REMINDER_SENDER_USER_ID;
  if(!senderUserId)return res.status(503).json({error:"Company reminder sender is not configured."});
  try {
    const db=admin();
    const sender=await getGoogleConnection(senderUserId);
    if(!sender.connected||String(sender.email).toLowerCase()!=="aiowtechs@gmail.com") {
      return res.status(503).json({error:"Connect aiowtechs@gmail.com to the configured Dayflow sender account."});
    }
    const preferences=fail(await db.from("daily_reminder_preferences").select("user_id,timezone").eq("enabled",true).limit(500));
    const results=[];
    for(const pref of preferences||[]) {
      const zone=safeZone(pref.timezone);
      const localDate=localDateInZone(new Date(),zone);
      try {
        const userResult=await db.auth.admin.getUserById(pref.user_id);
        const user=userResult.data?.user;
        if(userResult.error||!user?.email||!user.email_confirmed_at) {
          results.push({userId:pref.user_id,status:"skipped",reason:"No verified email address."});
          continue;
        }
        const existing=await db.from("daily_reminder_deliveries").select("id,status")
          .eq("user_id",pref.user_id).eq("local_date",localDate).maybeSingle();
        if(existing.error)throw new Error("Could not check previous reminder delivery.");
        if(existing.data?.status==="sent"||existing.data?.status==="sending") {
          results.push({userId:pref.user_id,status:"already-processed"});
          continue;
        }
        let delivery;
        if(existing.data?.status==="failed") {
          delivery=fail(await db.from("daily_reminder_deliveries").update({status:"sending",error_message:null})
            .eq("id",existing.data.id).select("id").single());
        } else {
          delivery=fail(await db.from("daily_reminder_deliveries").insert({user_id:pref.user_id,local_date:localDate,status:"sending"}).select("id").single());
        }
        const [events,tasks]=await Promise.all([
          db.from("calendar_events").select("title,location,starts_at,ends_at").eq("user_id",pref.user_id)
            .gte("starts_at",new Date().toISOString()).lt("starts_at",new Date(Date.now()+86400000).toISOString()).order("starts_at",{ascending:true}).limit(10),
          db.from("tasks").select("title,instruction,status,due_at").eq("created_by",pref.user_id)
            .not("status","in","(completed,cancelled)").order("updated_at",{ascending:false}).limit(6)
        ]);
        if(events.error||tasks.error)throw new Error("Could not prepare your daily reminder.");
        const name=String(user.user_metadata?.full_name||user.email.split("@")[0]).slice(0,80);
        const subject="Your Dayflow daily reminder";
        const body=reminderText(name,events.data||[],tasks.data||[],zone);
        const sent=await sendGoogleEmail(senderUserId,{to:user.email,subject,body});
        const saved=await db.from("daily_reminder_deliveries").update({
          status:"sent",message_id:sent.messageId,sent_at:new Date().toISOString(),error_message:null
        }).eq("id",delivery.id);
        if(saved.error)throw new Error("Email was sent but delivery status could not be saved.");
        results.push({userId:pref.user_id,status:"sent"});
      } catch(error) {
        const msg=String(error.message||"Delivery failed.").slice(0,400);
        await db.from("daily_reminder_deliveries").update({status:"failed",error_message:msg})
          .eq("user_id",pref.user_id).eq("local_date",localDate);
        results.push({userId:pref.user_id,status:"failed",reason:msg});
      }
    }
    res.json({processed:results.length,results});
  } catch(error) {
    console.error("Daily reminder dispatch:",error.message);
    res.status(500).json({error:"Daily reminder dispatch failed."});
  }
});

export default router;
