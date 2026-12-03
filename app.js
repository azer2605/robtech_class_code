import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = "https://vglzsfhcviodjihlrjxy.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_02VMcgBVUTj8UpARc0JPNA_Z7N679xv";
const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = id => document.getElementById(id);
const starter = `<!doctype html>
<html lang="uz"><head><meta charset="utf-8"><style>
body{font-family:Arial;padding:30px;background:#f2f7f5}h1{color:#159568}button{padding:12px 18px;border:0;border-radius:8px;background:#159568;color:white}
</style></head><body><h1>Salom, ROBTECH!</h1><p>Men HTML, CSS va JavaScript o‘rganyapman.</p>
<button onclick="alert('Barakalla!')">Meni bosing</button></body></html>`;

let editor, currentStudent=null, currentTask=null, saveTimer=null, presenceTimer=null;
let channel=null, isTeacher=false, lastLoadedCode="", loadingCode=false;
let presenceVisibilityHandler=null;

function show(view){["loginView","teacherView","studentView"].forEach(id=>$(id).classList.add("hidden"));$(view).classList.remove("hidden");}
function msg(id,text){$(id).textContent=text||"";}
function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function chooseMode(mode){$("teacherForm").classList.toggle("hidden",mode!=="teacher");$("studentForm").classList.toggle("hidden",mode!=="student");$("teacherTab").className=mode==="teacher"?"":"secondary";$("studentTab").className=mode==="student"?"":"secondary";msg("loginError","");}
$("teacherTab").onclick=()=>chooseMode("teacher");$("studentTab").onclick=()=>chooseMode("student");

$("teacherForm").addEventListener("submit",async e=>{
 e.preventDefault();msg("loginError","Kirilmoqda...");
 const {error}=await supabase.auth.signInWithPassword({email:$("teacherEmail").value.trim(),password:$("teacherPassword").value});
 if(error){msg("loginError","Email yoki parol noto‘g‘ri.");return;}
 const {data:{user}}=await supabase.auth.getUser();
 const {data:teacher,error:te}=await supabase.from("teachers").select("id").eq("user_id",user.id).maybeSingle();
 if(te||!teacher){await supabase.auth.signOut();msg("loginError","Bu hisob o‘qituvchi sifatida ro‘yxatdan o‘tmagan.");return;}
 isTeacher=true;show("teacherView");await refreshTeacher();subscribeTeacher();
});

$("studentForm").addEventListener("submit",async e=>{
 e.preventDefault();msg("loginError","PIN tekshirilmoqda...");
 const {data,error}=await supabase.functions.invoke("student-auth",{body:{action:"login_student",full_name:$("studentName").value.trim(),pin:$("studentPin").value.trim()}});
 if(error||!data?.success||!data?.token_hash){msg("loginError",data?.error||"Kirish amalga oshmadi.");return;}
 const {error:ve}=await supabase.auth.verifyOtp({token_hash:data.token_hash,type:"magiclink"});
 if(ve){msg("loginError","Sessiya tasdiqlanmadi. Qayta urinib ko‘ring.");return;}
 currentStudent=data.student;$("studentWelcome").textContent=`Salom, ${currentStudent.full_name}!`;
 show("studentView");await initStudentWorkspace();startPresence();
});

async function invoke(action,payload={}){
 const {data,error}=await supabase.functions.invoke("student-auth",{body:{action,...payload}});
 if(error) throw new Error(data?.details||data?.error||error.message);
 if(data?.success===false||data?.error) throw new Error(data.details||data.error);
 return data;
}
async function refreshTeacher(){await Promise.all([loadStudents(),loadTasks(),loadLive()]);}
async function loadStudents(){
 const {data,error}=await supabase.from("students").select("id,full_name,created_at").order("created_at");
 if(error){$("studentList").textContent="O‘quvchilarni olishda xato: "+error.message;return;}
 $("totalStudents").textContent=`${data.length} / 9`;$("studentList").innerHTML="";
 for(const s of data){
  const row=document.createElement("div");row.className="item studentrow";
  const left=document.createElement("div");left.innerHTML=`<b>${escapeHtml(s.full_name)}</b><div class="small" id="presence-${s.id}">Holat tekshirilmoqda...</div>`;
  const del=document.createElement("button");del.className="danger";del.textContent="O‘chirish";
  del.onclick=async()=>{if(!confirm(`${s.full_name} va uning barcha dars ishlari butunlay o‘chirilsinmi?`))return;del.disabled=true;try{await invoke("delete_student",{student_id:s.id});await refreshTeacher();}catch(e){alert(e.message);del.disabled=false;}};
  row.append(left,del);$("studentList").append(row);
 }
 if(!data.length)$("studentList").textContent="Hozircha o‘quvchilar yo‘q.";
 await updatePresenceLabels();
}
async function updatePresenceLabels(){
 // Avval barcha o'quvchilarni oflayn deb belgilang.
 document.querySelectorAll('[id^="presence-"]').forEach(el => {
  el.innerHTML = '<span class="offline">● Oflayn</span>';
 });

 const { data, error } = await supabase
  .from("live_presence")
  .select("student_id,last_seen");

 if (error) {
  $("onlineStudents").textContent = "—";
  document.querySelectorAll('[id^="presence-"]').forEach(el => {
   el.innerHTML = '<span class="offline">● Holatni olishda xato</span>';
  });
  console.error("Presence o'qishda xato:", error.message);
  return;
 }

 const cutoff = Date.now() - 45000;
 let online = 0;

 for (const p of data || []) {
  const on = new Date(p.last_seen).getTime() > cutoff;
  if (on) online++;
  const el = $(`presence-${p.student_id}`);
  if (el) {
   el.innerHTML = `<span class="${on ? "online" : "offline"}">● ${on ? "Onlayn" : "Oflayn"}</span>`;
  }
 }
 $("onlineStudents").textContent = String(online);
}
async function loadTasks(){
 const {data,error}=await supabase.from("classroom_tasks").select("*").order("created_at",{ascending:false});
 if(error){$("taskList").textContent=error.message;return;}
 $("taskCount").textContent=String(data.length);$("taskList").innerHTML="";
 for(const t of data){const el=document.createElement("div");el.className="item";
  el.innerHTML=`<div class="bar"><b>${escapeHtml(t.title)}</b><button class="danger" data-id="${t.id}">O‘chirish</button></div><div class="small">${escapeHtml(t.description)}</div><div class="small">${t.is_active?"Faol topshiriq":"Faol emas"}</div>`;
  el.querySelector("button").onclick=async()=>{if(!confirm("Topshiriq o‘chirilsinmi?"))return;try{await invoke("delete_task",{task_id:t.id});await loadTasks();}catch(e){alert(e.message);}};
  $("taskList").append(el);
 }
 if(!data.length)$("taskList").textContent="Hali topshiriq yaratilmagan.";
}
async function loadLive(){
 const {data,error}=await supabase.from("student_submissions").select("id,student_id,assignment_id,code,updated_at,status,grade,feedback,students(full_name),classroom_tasks(title)").order("updated_at",{ascending:false});
 if(error){$("liveList").textContent="Jonli ishlarni olishda xato: "+error.message;return;}
 $("submittedCount").textContent=String(data.length);$("liveList").innerHTML="";
 for(const s of data){const el=document.createElement("div");el.className="item";
  const name=s.students?.full_name||"O‘quvchi";const title=s.classroom_tasks?.title||"Topshiriq";
  el.innerHTML=`<div class="bar"><b>${escapeHtml(name)} — ${escapeHtml(title)}</b><span class="badge">${escapeHtml(s.status)}</span></div><div class="small">Yangilandi: ${new Date(s.updated_at).toLocaleTimeString()}</div><textarea readonly style="margin-top:8px;height:100px">${escapeHtml(s.code)}</textarea><div class="split" style="margin-top:8px"><input type="number" min="0" max="100" placeholder="Baho 0–100" value="${s.grade??""}" class="grade"><input placeholder="O‘qituvchi izohi" value="${escapeHtml(s.feedback||"")}" class="feedbackInput"></div><button style="margin-top:8px">Bahoni saqlash</button>`;
  el.querySelector("button").onclick=async()=>{try{await invoke("grade_submission",{submission_id:s.id,grade:Number(el.querySelector(".grade").value),feedback:el.querySelector(".feedbackInput").value});alert("Baho saqlandi.");}catch(e){alert(e.message);}};
  $("liveList").append(el);
 }
 if(!data.length)$("liveList").textContent="O‘quvchilar hali kod yozishni boshlamagan.";
}
$("createStudentForm").onsubmit=async e=>{e.preventDefault();msg("createStudentMessage","Yaratilmoqda...");try{const d=await invoke("create_student",{full_name:$("newStudentName").value.trim(),pin:$("newStudentPin").value.trim()});msg("createStudentMessage",`Yaratildi: ${d.student.full_name}`);e.target.reset();await loadStudents();}catch(err){msg("createStudentMessage",err.message);}};
$("refreshStudents").onclick=loadStudents;
$("taskForm").onsubmit=async e=>{e.preventDefault();msg("taskMessage","Tarqatilmoqda...");try{await invoke("create_task",{title:$("taskTitle").value.trim(),description:$("taskDescription").value.trim()});e.target.reset();msg("taskMessage","Topshiriq barcha o‘quvchilarga tarqatildi.");await loadTasks();}catch(err){msg("taskMessage",err.message);}};
document.querySelectorAll("[data-panel]").forEach(b=>b.onclick=()=>{document.querySelectorAll("[data-panel]").forEach(x=>x.classList.toggle("active",x===b));["overviewPanel","tasksPanel","monitorPanel"].forEach(id=>$(id).classList.add("hidden"));$(b.dataset.panel).classList.remove("hidden");if(b.dataset.panel==="monitorPanel")loadLive();});

function subscribeTeacher(){
 channel=supabase.channel("teacher-live-room").on("postgres_changes",{event:"*",schema:"public",table:"student_submissions"},()=>loadLive())
 .on("postgres_changes",{event:"*",schema:"public",table:"live_presence"},()=>{updatePresenceLabels();loadStudents();})
 .on("postgres_changes",{event:"*",schema:"public",table:"classroom_tasks"},()=>loadTasks()).subscribe();
 setInterval(updatePresenceLabels,15000);
}
async function initStudentWorkspace(){
 const {data:tasks}=await supabase.from("classroom_tasks").select("*").eq("is_active",true).order("created_at",{ascending:false}).limit(1);
 currentTask=tasks?.[0]||null;
 $("currentTaskTitle").textContent=currentTask?.title||"Topshiriq kutilmoqda";
 $("taskText").textContent=currentTask?.description||"O‘qituvchi topshiriq yuborishini kuting.";
 await loadStudentCode();
 await loadTeacherFeedback();
 if(!editor){
  const script=document.createElement("script");script.src="https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min/vs/loader.min.js";
  script.onload=()=>{window.require.config({paths:{vs:"https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.2/min/vs"}});window.require(["vs/editor/editor.main"],()=>{
   editor=monaco.editor.create($("studentEditor"),{value:lastLoadedCode||starter,language:"html",theme:"vs-dark",automaticLayout:true,minimap:{enabled:false},fontSize:14,wordWrap:"on",tabSize:2});
   editor.onDidChangeModelContent(()=>{if(loadingCode)return;$("editorStatus").textContent="Saqlash kutilmoqda...";scheduleSave();});
  });};document.head.appendChild(script);
 }else{editor.layout();}
 subscribeStudent();
}
async function loadStudentCode(){
 if(!currentTask)return;
 const {data}=await supabase.from("student_submissions").select("code").eq("student_id",currentStudent.id).eq("assignment_id",currentTask.id).maybeSingle();
 lastLoadedCode=data?.code||starter;
}
function scheduleSave(){clearTimeout(saveTimer);saveTimer=setTimeout(saveCode,900);}
async function saveCode(){
 if(!editor||!currentTask)return;
 $("saveStatus").textContent="Saqlanmoqda...";
 const code=editor.getValue();
 const {error}=await supabase.from("student_submissions").upsert({
  student_id:currentStudent.id,assignment_id:currentTask.id,code,status:"working",updated_at:new Date().toISOString()
 },{onConflict:"student_id,assignment_id"});
 if(error){$("saveStatus").textContent="Saqlash xatosi";$("editorStatus").textContent=error.message;return;}
 lastLoadedCode=code;$("saveStatus").textContent="Avtomatik saqlandi";$("editorStatus").textContent="Saqlandi";
}
async function loadTeacherFeedback(){
 if(!currentTask)return;
 const {data}=await supabase.from("student_submissions").select("grade,feedback,status").eq("student_id",currentStudent.id).eq("assignment_id",currentTask.id).maybeSingle();
 if(data?.feedback||data?.grade!==null){$("studentMessage").textContent=`O‘qituvchi bahosi: ${data.grade??"—"}. Izoh: ${data.feedback||"—"}`;}
}
function subscribeStudent(){
 channel=supabase.channel("student-task-"+currentStudent.id).on("postgres_changes",{event:"*",schema:"public",table:"classroom_tasks"},async()=>{const {data}=await supabase.from("classroom_tasks").select("*").eq("is_active",true).order("created_at",{ascending:false}).limit(1);if(data?.[0]){currentTask=data[0];$("currentTaskTitle").textContent=currentTask.title;$("taskText").textContent=currentTask.description;await loadStudentCode();if(editor){loadingCode=true;editor.setValue(lastLoadedCode);loadingCode=false;}}})
 .on("postgres_changes",{event:"UPDATE",schema:"public",table:"student_submissions",filter:`student_id=eq.${currentStudent.id}`},loadTeacherFeedback).subscribe();
}
function startPresence(){
 if (!currentStudent) return;
 clearInterval(presenceTimer);

 const ping = async () => {
  if (!currentStudent) return;
  const { error } = await supabase
   .from("live_presence")
   .upsert(
    { student_id: currentStudent.id, last_seen: new Date().toISOString() },
    { onConflict: "student_id" }
   );

  if (error) {
   $("saveStatus").textContent = "Onlayn holat yuborilmadi";
   console.error("Presence yozishda xato:", error.message);
  } else {
   $("saveStatus").textContent = "Tizimga ulangan";
  }
 };

 ping();
 presenceTimer = setInterval(ping, 15000);
 if (presenceVisibilityHandler) {
  document.removeEventListener("visibilitychange", presenceVisibilityHandler);
 }
 presenceVisibilityHandler = ping;
 document.addEventListener("visibilitychange", presenceVisibilityHandler);
}
$("runCode").onclick=()=>{if(editor)$("preview").srcdoc=editor.getValue();};
$("resetCode").onclick=()=>{if(editor){editor.setValue(starter);$("preview").srcdoc="";}};
$("submitWork").onclick=async()=>{if(!currentTask||!editor){msg("studentMessage","Hozir faol topshiriq yo‘q.");return;}await saveCode();const {error}=await supabase.from("student_submissions").upsert({student_id:currentStudent.id,assignment_id:currentTask.id,code:editor.getValue(),status:"submitted",submitted_at:new Date().toISOString(),updated_at:new Date().toISOString()},{onConflict:"student_id,assignment_id"});msg("studentMessage",error?"Topshirishda xato: "+error.message:"Ish o‘qituvchiga topshirildi.");};
async function logout(){
 clearInterval(presenceTimer);clearTimeout(saveTimer);if(currentStudent){await supabase.from("live_presence").delete().eq("student_id",currentStudent.id);}
 if(channel){await supabase.removeChannel(channel);channel=null;}await supabase.auth.signOut();currentStudent=null;isTeacher=false;editor?.dispose();editor=null;$("teacherPassword").value="";$("studentPin").value="";show("loginView");chooseMode("teacher");
}
$("logoutTeacher").onclick=logout;$("logoutStudent").onclick=logout;
chooseMode("teacher");
