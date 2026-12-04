import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import multer from "multer";
import AdmZip from "adm-zip";
import Docker from "dockerode";
import { v4 as uuid } from "uuid";

const app = express();
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }));
const ROOT = path.resolve(process.env.DATA_DIR || "./data");
const USERS = path.join(ROOT, "users.json");
const PROJECTS = path.join(ROOT, "projects.json");
const PLANS = path.join(ROOT, "plans.json");
const PAYMENTS = path.join(ROOT, "payments.json");
const RECEIPTS = path.join(ROOT, "receipts");
const WORKSPACES = path.join(ROOT, "workspaces");
const PACKAGE_DIR = path.join(ROOT, "packages");
const TMP_DIR = path.join(ROOT, "tmp");
for (const p of [ROOT, RECEIPTS, WORKSPACES, PACKAGE_DIR, TMP_DIR]) fs.mkdirSync(p, { recursive: true });
const read = (p, fallback=[]) => { try { return JSON.parse(fs.readFileSync(p,"utf8")); } catch { return fallback; } };
const write = (p, value) => { const tmp=p+".tmp"; fs.writeFileSync(tmp,JSON.stringify(value,null,2),{mode:0o600}); fs.renameSync(tmp,p); try{fs.chmodSync(p,0o600)}catch{} };
for (const [p,v] of [[USERS,[]],[PROJECTS,[]],[PLANS,[]],[PAYMENTS,[]]]) if (!fs.existsSync(p)) write(p,v);
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32 || secret.includes("CHANGE_THIS")) throw new Error("Set a private random JWT_SECRET of at least 32 characters in .env before starting");
const docker = new Docker({ socketPath: process.env.DOCKER_SOCKET || "/var/run/docker.sock" });
const RUNNER_NETWORK = process.env.RUNNER_NETWORK || "bridge";
const upload = multer({ dest: TMP_DIR, limits: { fileSize: (Number(process.env.UPLOAD_LIMIT_MB)||100)*1024*1024 } });
const receiptUpload = multer({ dest: RECEIPTS, limits: { fileSize: 8*1024*1024 } });
const clean = s => String(s||"").trim().slice(0,64);
function tokenFor(user){ return jwt.sign({ id:user.id, role:user.role }, secret || "unsafe-development-secret-change-me", {expiresIn:"7d"}); }
function auth(req,res,next){ try { const t=(req.headers.authorization||"").replace(/^Bearer /,""); req.auth=jwt.verify(t,secret||"unsafe-development-secret-change-me"); next(); } catch { res.status(401).json({error:"Login required"}); } }
function admin(req,res,next){ if(req.auth?.role!=="admin") return res.status(403).json({error:"Admin only"}); next(); }
function me(req){ return read(USERS,[]).find(u=>u.id===req.auth.id); }
function safeExtract(zipFile, dest){
  const zip = new AdmZip(zipFile), entries=zip.getEntries();
  if(entries.length>5000) throw new Error("ZIP has too many entries");
  let expanded=0; for(const entry of entries){ expanded+=Number(entry.header.size)||0; if(expanded>500*1024*1024) throw new Error("Expanded ZIP exceeds 500 MB");
    const name=entry.entryName.replace(/\\/g,"/");
    if(name.startsWith("/") || name.split("/").includes("..") || name.includes("\0")) throw new Error("Unsafe ZIP entry rejected");
    const mode=(entry.header.attr>>>16)&0o170000; if(mode===0o120000) throw new Error("ZIP symbolic links are not allowed");
    const target=path.resolve(dest,name);
    if(target!==dest && !target.startsWith(dest+path.sep)) throw new Error("Unsafe ZIP path rejected");
  }
  zip.extractAllTo(dest,true);
}
function projectDir(p){ return path.join(WORKSPACES,p.ownerId,p.id); }
function prepareRunnerAccess(root){const walk=d=>{fs.chmodSync(d,0o770);for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isSymbolicLink())throw new Error("Symbolic links are not allowed");if(e.isDirectory())walk(f);else{try{fs.chownSync(f,1000,1000)}catch{}fs.chmodSync(f,0o660)}}try{fs.chownSync(d,1000,1000)}catch{}};walk(root)}
function rejectSymlinkPath(root,target){let cur=root;for(const part of path.relative(root,target).split(path.sep).filter(Boolean)){cur=path.join(cur,part);if(fs.existsSync(cur)&&fs.lstatSync(cur).isSymbolicLink())throw new Error("Symbolic links are not allowed");}}
function pullImage(image){ return new Promise((resolve,reject)=>docker.pull(image,(err,stream)=>{ if(err)return reject(err); docker.modem.followProgress(stream,(error)=>error?reject(error):resolve()); })); }
function expirePlans(){ const users=read(USERS,[]); let changed=false; for(const u of users){ if(u.plan!=="Free" && u.planExpiresAt && Date.parse(u.planExpiresAt)<=Date.now()){u.plan="Free";u.planExpiresAt=null;u.projectLimit=4;changed=true;} } if(changed)write(USERS,users); }
function ownedProject(req,id){ const p=read(PROJECTS,[]).find(x=>x.id===id && (x.ownerId===req.auth.id || req.auth.role==="admin")); return p; }

app.get("/api/health",(_req,res)=>res.json({ok:true,name:"GAMING XBM2K HOSTING WEB"}));
app.post("/api/register",async(req,res)=>{
  const email=String(req.body.email||"").trim().toLowerCase(), password=String(req.body.password||"");
  if(!/^\S+@\S+\.\S+$/.test(email)||password.length<10) return res.status(400).json({error:"Valid email and password (10+ characters) required"});
  const users=read(USERS,[]); if(users.some(u=>u.email===email)) return res.status(409).json({error:"Account already exists"});
  const user={id:uuid(),email,passwordHash:await bcrypt.hash(password,12),role:"user",plan:"Free",planExpiresAt:null,createdAt:new Date().toISOString()};
  users.push(user);write(USERS,users);res.json({token:tokenFor(user),user:{id:user.id,email:user.email,role:user.role,plan:user.plan}});
});
app.post("/api/login",async(req,res)=>{
  const email=String(req.body.email||"").trim().toLowerCase(),password=String(req.body.password||"");
  let users=read(USERS,[]);
  if(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD && email===process.env.ADMIN_EMAIL.toLowerCase()){
    let a=users.find(u=>u.email===email);
    if(!a){a={id:uuid(),email,passwordHash:await bcrypt.hash(process.env.ADMIN_PASSWORD,12),role:"admin",plan:"ADMIN",projectLimit:999999};users.push(a);write(USERS,users);}else{a.role="admin";a.passwordHash=await bcrypt.hash(process.env.ADMIN_PASSWORD,12);a.projectLimit=999999;write(USERS,users);}
  }
  const u=users.find(x=>x.email===email);
  if(!u || !(await bcrypt.compare(password,u.passwordHash))) return res.status(401).json({error:"Incorrect email or password"});
  res.json({token:tokenFor(u),user:{id:u.id,email:u.email,role:u.role,plan:u.plan}});
});
app.get("/api/me",auth,(req,res)=>{expirePlans();const u=me(req);if(!u)return res.status(404).end();res.json({id:u.id,email:u.email,role:u.role,plan:u.plan,planExpiresAt:u.planExpiresAt||null,projectLimit:u.projectLimit||4});});
app.get("/api/projects",auth,(req,res)=>res.json(read(PROJECTS,[]).filter(p=>p.ownerId===req.auth.id||req.auth.role==="admin").map(p=>({...p,publicUrl:p.isStatic?"/site/"+p.id+"/":null}))));
app.post("/api/projects",auth,upload.single("archive"),(req,res)=>{
  if(!req.file)return res.status(400).json({error:"Upload a ZIP project"});
  const projects=read(PROJECTS,[]), user=me(req), count=projects.filter(p=>p.ownerId===req.auth.id).length;
  const limit=user.role==="admin"?Infinity:(user.projectLimit|| (user.plan==="Free"?4:10)); if(count>=limit){fs.unlinkSync(req.file.path);return res.status(403).json({error:"Free plan limit is 4 projects. Upgrade to VIP."});}
  const id=uuid(),name=clean(req.body.name)||"My Project",runtime=["node","python","php","static"].includes(req.body.runtime)?req.body.runtime:"node",dest=path.join(WORKSPACES,req.auth.id,id);
  try{fs.mkdirSync(dest,{recursive:true});safeExtract(req.file.path,dest);prepareRunnerAccess(dest);}catch(e){fs.rmSync(dest,{recursive:true,force:true});fs.unlinkSync(req.file.path);return res.status(400).json({error:e.message});}
  fs.unlinkSync(req.file.path);
  const p={id,ownerId:req.auth.id,name,runtime,isStatic:runtime==="static",status:"stopped",createdAt:new Date().toISOString(),containerId:null};
  projects.push(p);write(PROJECTS,projects);res.status(201).json({...p,publicUrl:p.isStatic?"/site/"+p.id+"/":null});
});
app.delete("/api/projects/:id",auth,async(req,res)=>{
  const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});
  if(p.containerId){try{const c=docker.getContainer(p.containerId);await c.stop({t:3}).catch(()=>{});await c.remove({force:true});}catch{}}
  write(PROJECTS,read(PROJECTS,[]).filter(x=>x.id!==p.id));fs.rmSync(projectDir(p),{recursive:true,force:true});res.json({ok:true});
});
app.post("/api/projects/:id/start",auth,async(req,res)=>{
  const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});
  if(p.runtime==="static") return res.status(400).json({error:"Static websites are published automatically; no process start is required"});
  try{
    const d=projectDir(p),files=fs.readdirSync(d);
    if(!files.length) return res.status(400).json({error:"Upload project files first"});
    const pkg=path.join(d,"package.json"),py=path.join(d,"requirements.txt");
    const image=p.runtime==="python"?(process.env.PYTHON_IMAGE||"python:3.12-alpine"):p.runtime==="php"?(process.env.PHP_IMAGE||"php:8.3-cli-alpine"):(process.env.NODE_IMAGE||"node:22-alpine");
    await pullImage(image);
    const command=p.runtime==="python"?"if [ -f requirements.txt ]; then pip install --user --no-cache-dir -r requirements.txt; fi; if [ -f main.py ]; then python main.py; elif [ -f bot.py ]; then python bot.py; else exit 1; fi":p.runtime==="php"?"if [ -d public ]; then php -S 0.0.0.0:8080 -t public; else php -S 0.0.0.0:8080 -t .; fi":"if [ -f package.json ]; then npm install --omit=dev && npm start; elif [ -f index.js ]; then node index.js; elif [ -f bot.js ]; then node bot.js; else exit 1; fi"; then pip install --user --no-cache-dir -r requirements.txt; fi; if [ -f main.py ]; then python main.py; else python bot.py; fi":"if [ -f package.json ]; then npm install --omit=dev && npm start; elif [ -f index.js ]; then node index.js; elif [ -f bot.js ]; then node bot.js; else echo 'No package.json or index.js found'; exit 1; fi";
    const c=await docker.createContainer({Image:image,Cmd:["sh","-lc",command],WorkingDir:"/app",User:"1000:1000",Env:["HOME=/tmp","PORT=8080",...Object.entries(p.env||{}).map(([k,v])=>k+"="+v)],ExposedPorts:{"8080/tcp":{}},HostConfig:{Binds:[d+":/app"],Memory:536870912,NanoCpus:1000000000,PidsLimit:128,CapDrop:["ALL"],SecurityOpt:["no-new-privileges:true"],NetworkMode:RUNNER_NETWORK,AutoRemove:false}});
    await c.start();p.containerId=c.id;p.status="running";p.runtimeImage=image;write(PROJECTS,read(PROJECTS,[]).map(x=>x.id===p.id?p:x));res.json({ok:true,status:p.status});
  }catch(e){res.status(500).json({error:"Container start failed: "+e.message});}
});
app.post("/api/projects/:id/stop",auth,async(req,res)=>{
  const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});
  try{if(p.containerId){const c=docker.getContainer(p.containerId);await c.stop({t:5}).catch(()=>{});await c.remove({force:true}).catch(()=>{});}p.containerId=null;p.status="stopped";write(PROJECTS,read(PROJECTS,[]).map(x=>x.id===p.id?p:x));res.json({ok:true,status:p.status});}catch(e){res.status(500).json({error:e.message});}
});
app.post("/api/projects/:id/restart",auth,async(req,res)=>{const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});if(p.runtime==="static")return res.json({ok:true,status:"static"});if(p.containerId){try{const old=docker.getContainer(p.containerId);await old.stop({t:3}).catch(()=>{});await old.remove({force:true}).catch(()=>{});}catch{}}p.containerId=null;p.status="stopped";try{const d=projectDir(p),image=p.runtime==="python"?(process.env.PYTHON_IMAGE||"python:3.12-alpine"):(process.env.NODE_IMAGE||"node:22-alpine");await pullImage(image);const command=p.runtime==="python"?"if [ -f requirements.txt ]; then pip install --user --no-cache-dir -r requirements.txt; fi; if [ -f main.py ]; then python main.py; else python bot.py; fi":"if [ -f package.json ]; then npm install --omit=dev && npm start; elif [ -f index.js ]; then node index.js; else node bot.js; fi";const c=await docker.createContainer({Image:image,Cmd:["sh","-lc",command],WorkingDir:"/app",User:"1000:1000",Env:["HOME=/tmp","PORT=8080",...Object.entries(p.env||{}).map(([k,v])=>k+"="+v)],ExposedPorts:{"8080/tcp":{}},HostConfig:{Binds:[d+":/app"],Memory:536870912,NanoCpus:1000000000,PidsLimit:128,CapDrop:["ALL"],SecurityOpt:["no-new-privileges:true"],NetworkMode:RUNNER_NETWORK,AutoRemove:false}});await c.start();p.containerId=c.id;p.status="running";write(PROJECTS,read(PROJECTS,[]).map(x=>x.id===p.id?p:x));res.json({ok:true,status:"running"});}catch(e){p.status="error";write(PROJECTS,read(PROJECTS,[]).map(x=>x.id===p.id?p:x));res.status(500).json({error:"Restart failed: "+e.message});}});
app.get("/api/projects/:id/env",auth,(req,res)=>{const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});res.json(p.env||{});});
app.put("/api/projects/:id/env",auth,(req,res)=>{const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});if(!req.body||typeof req.body!=="object"||Array.isArray(req.body))return res.status(400).json({error:"Send a key/value object"});const env={};for(const [k,v] of Object.entries(req.body)){if(!/^[A-Z_][A-Z0-9_]{0,63}$/i.test(k)||String(v).length>2048)return res.status(400).json({error:"Invalid environment variable"});env[k]=String(v);}p.env=env;write(PROJECTS,read(PROJECTS,[]).map(x=>x.id===p.id?p:x));res.json({ok:true,keys:Object.keys(env)});});
app.get("/api/projects/:id/files",auth,(req,res)=>{const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});const root=projectDir(p);const walk=(dir,rel="")=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{const r=path.posix.join(rel,e.name);if(e.isSymbolicLink())return[];return e.isDirectory()?walk(path.join(dir,e.name),r):[{path:r,size:fs.statSync(path.join(dir,e.name)).size}]}).slice(0,500);res.json(walk(root));});

app.get("/api/projects/:id/file",auth,(req,res)=>{try{const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});const root=projectDir(p),rel=String(req.query.path||""),file=path.resolve(root,rel);if(file===root||!file.startsWith(root+path.sep))return res.status(400).json({error:"Invalid file path"});rejectSymlinkPath(root,file);if(!fs.existsSync(file)||!fs.statSync(file).isFile()||fs.lstatSync(file).isSymbolicLink())return res.status(404).json({error:"File not found"});res.type("text/plain").send(fs.readFileSync(file,"utf8"));}catch(e){res.status(400).json({error:e.message});}});
app.put("/api/projects/:id/file",auth,(req,res)=>{try{const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});const root=projectDir(p),file=path.resolve(root,String(req.body.path||""));if(file===root||!file.startsWith(root+path.sep))return res.status(400).json({error:"Invalid file path"});rejectSymlinkPath(root,file);const content=String(req.body.content||"");if(Buffer.byteLength(content)>1048576)return res.status(413).json({error:"File too large"});fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,content);res.json({ok:true});}catch(e){res.status(400).json({error:e.message});}});
app.delete("/api/projects/:id/file",auth,(req,res)=>{try{const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});const root=projectDir(p),file=path.resolve(root,String(req.body.path||""));if(file===root||!file.startsWith(root+path.sep))return res.status(400).json({error:"Invalid file path"});rejectSymlinkPath(root,file);if(!fs.existsSync(file))return res.status(404).json({error:"File not found"});fs.rmSync(file,{recursive:true,force:true});res.json({ok:true});}catch(e){res.status(400).json({error:e.message});}});
app.get("/api/settings",(_req,res)=>{const x=read(path.join(ROOT,"settings.json"),{});res.json({paymentInstructions:x.paymentInstructions||"",qrImage:x.qrImage||null,logo:x.logo||null,banner:x.banner||null,background:x.background||null});});
app.put("/api/admin/settings",auth,admin,(req,res)=>{const f=path.join(ROOT,"settings.json"),x=read(f,{});x.paymentInstructions=String(req.body.paymentInstructions||"").slice(0,2000);write(f,x);res.json({ok:true});});
app.get("/api/packages",(_req,res)=>res.json(read(path.join(ROOT,"packages.json"),[]).map(({id,name,runtime,description,imageUrl})=>({id,name,runtime,description,imageUrl}))));
app.post("/api/projects/from-package",auth,(req,res)=>{const a=read(path.join(ROOT,"packages.json"),[]),pkg=a.find(x=>x.id===req.body.packageId&&x.templateFolder);if(!pkg)return res.status(404).json({error:"Package template not found"});const all=read(PROJECTS,[]),u=me(req),limit=u.role==="admin"?Infinity:(u.projectLimit||(u.plan==="Free"?4:10));if(all.filter(x=>x.ownerId===u.id).length>=limit)return res.status(403).json({error:"Project limit reached. Upgrade to VIP."});const id=uuid(),dest=path.join(WORKSPACES,u.id,id),src=path.join(PACKAGE_DIR,pkg.templateFolder);try{if(!fs.existsSync(src))throw Error("Template files missing");fs.mkdirSync(dest,{recursive:true});fs.cpSync(src,dest,{recursive:true});prepareRunnerAccess(dest);const p={id,ownerId:u.id,name:clean(req.body.name)||pkg.name,runtime:pkg.runtime,isStatic:pkg.runtime==="static",status:"stopped",createdAt:new Date().toISOString(),containerId:null};all.push(p);write(PROJECTS,all);res.status(201).json({...p,publicUrl:p.isStatic?"/site/"+p.id+"/":null})}catch(e){fs.rmSync(dest,{recursive:true,force:true});res.status(500).json({error:e.message})}});
app.post("/api/admin/packages/upload",auth,admin,upload.single("archive"),(req,res)=>{if(!req.file)return res.status(400).json({error:"Choose a ZIP template"});const id=uuid(),folder=id,dest=path.join(PACKAGE_DIR,folder),runtime=["node","python","php","static"].includes(req.body.runtime)?req.body.runtime:"node";try{fs.mkdirSync(dest,{recursive:true});safeExtract(req.file.path,dest);const p={id,name:clean(req.body.name),runtime,description:String(req.body.description||"").slice(0,300),templateFolder:folder,createdAt:new Date().toISOString()};if(!p.name)throw Error("Package name required");const a=read(path.join(ROOT,"packages.json"),[]);a.push(p);write(path.join(ROOT,"packages.json"),a);res.status(201).json({id:p.id,name:p.name,runtime:p.runtime})}catch(e){fs.rmSync(dest,{recursive:true,force:true});res.status(400).json({error:e.message})}finally{if(fs.existsSync(req.file.path))fs.unlinkSync(req.file.path)}});
app.get("/api/admin/packages",auth,admin,(_req,res)=>res.json(read(path.join(ROOT,"packages.json"),[])));
app.post("/api/admin/packages",auth,admin,(req,res)=>{const f=path.join(ROOT,"packages.json"),a=read(f,[]),p={id:uuid(),name:clean(req.body.name),runtime:["node","python","php","static"].includes(req.body.runtime)?req.body.runtime:"node",description:String(req.body.description||"").slice(0,300)};if(!p.name)return res.status(400).json({error:"Package name required"});a.push(p);write(f,a);res.status(201).json(p);});
app.post("/api/admin/packages/:id/image",auth,admin,upload.single("image"),(req,res)=>{const a=read(path.join(ROOT,"packages.json"),[]),p=a.find(x=>x.id===req.params.id);if(!p){if(req.file)fs.unlinkSync(req.file.path);return res.status(404).json({error:"Package not found"});}if(!req.file)return res.status(400).json({error:"Image required"});const ext=req.file.mimetype==="image/png"?".png":req.file.mimetype==="image/webp"?".webp":req.file.mimetype==="image/jpeg"?".jpg":null;if(!ext){fs.unlinkSync(req.file.path);return res.status(400).json({error:"PNG/JPG/WEBP only"});}const name="pkg-"+uuid()+ext;fs.renameSync(req.file.path,path.join(ROOT,name));p.imageUrl="/media/"+name;write(path.join(ROOT,"packages.json"),a);res.json({ok:true,imageUrl:p.imageUrl});});
app.post("/api/admin/plans/:id/image",auth,admin,upload.single("image"),(req,res)=>{const a=read(PLANS,[]),p=a.find(x=>x.id===req.params.id);if(!p){if(req.file)fs.unlinkSync(req.file.path);return res.status(404).json({error:"Plan not found"});}if(!req.file)return res.status(400).json({error:"Image required"});const ext=req.file.mimetype==="image/png"?".png":req.file.mimetype==="image/webp"?".webp":req.file.mimetype==="image/jpeg"?".jpg":null;if(!ext){fs.unlinkSync(req.file.path);return res.status(400).json({error:"PNG/JPG/WEBP only"});}const name="plan-"+uuid()+ext;fs.renameSync(req.file.path,path.join(ROOT,name));p.imageUrl="/media/"+name;write(PLANS,a);res.json({ok:true,imageUrl:p.imageUrl});});
app.delete("/api/admin/packages/:id",auth,admin,(req,res)=>{const f=path.join(ROOT,"packages.json"),a=read(f,[]),p=a.find(x=>x.id===req.params.id);if(p?.templateFolder)fs.rmSync(path.join(PACKAGE_DIR,p.templateFolder),{recursive:true,force:true});write(f,a.filter(x=>x.id!==req.params.id));res.json({ok:true});});
app.delete("/api/admin/packages",auth,admin,(_req,res)=>{fs.rmSync(PACKAGE_DIR,{recursive:true,force:true});fs.mkdirSync(PACKAGE_DIR,{recursive:true});write(path.join(ROOT,"packages.json"),[]);res.json({ok:true});});
app.post("/api/admin/settings-image",auth,admin,upload.single("image"),(req,res)=>{if(!req.file)return res.status(400).json({error:"Image required"});const ext=path.extname(req.file.originalname).toLowerCase();if(![".png",".jpg",".jpeg",".webp"].includes(ext)){fs.unlinkSync(req.file.path);return res.status(400).json({error:"PNG/JPG/WEBP only"});}const name="qr-"+uuid()+ext;fs.renameSync(req.file.path,path.join(ROOT,name));const f=path.join(ROOT,"settings.json"),x=read(f,{});x.qrImage="/media/"+name;write(f,x);res.json({ok:true,qrImage:x.qrImage});});
app.get("/media/:name",(req,res)=>{if(!/^(qr|logo|banner|background|plan|pkg)-[0-9a-f-]+\.(png|jpg|jpeg|webp)$/.test(req.params.name))return res.status(404).end();const f=path.join(ROOT,req.params.name);if(!fs.existsSync(f))return res.status(404).end();res.sendFile(f);});
app.get("/api/projects/:id/logs",auth,async(req,res)=>{
  const p=ownedProject(req,req.params.id);if(!p)return res.status(404).json({error:"Project not found"});
  if(!p.containerId)return res.json({logs:"Container is stopped."});
  try{const stream=await docker.getContainer(p.containerId).logs({stdout:true,stderr:true,tail:100});res.type("text/plain").send(stream.toString());}catch(e){res.status(500).json({error:e.message});}
});
app.get("/api/plans",(_req,res)=>res.json(read(PLANS,[])));
app.get("/api/admin/settings",auth,admin,(_req,res)=>res.json(read(path.join(ROOT,"settings.json"),{paymentInstructions:"",qrImage:null} )));
app.put("/api/admin/settings",auth,admin,(req,res)=>{const v={paymentInstructions:String(req.body.paymentInstructions||"").slice(0,2000),qrImage:String(req.body.qrImage||"").slice(0,255)};write(path.join(ROOT,"settings.json"),v);res.json({ok:true,...v});});
app.delete("/api/admin/plans",auth,admin,(_req,res)=>{write(PLANS,[]);res.json({ok:true});});
app.put("/api/admin/plans/:id",auth,admin,(req,res)=>{const plans=read(PLANS,[]),p=plans.find(x=>x.id===req.params.id);if(!p)return res.status(404).json({error:"Plan not found"});p.name=clean(req.body.name)||p.name;p.price=Math.max(0,Number(req.body.price)||0);p.days=Math.max(1,Number(req.body.days)||30);p.projectLimit=Math.max(1,Number(req.body.projectLimit)||10);p.description=String(req.body.description||"").slice(0,500);write(PLANS,plans);res.json(p);});
app.post("/api/payments",auth,receiptUpload.single("receipt"),(req,res)=>{
  if(!req.file)return res.status(400).json({error:"Upload payment receipt image"});
  const planId=clean(req.body.planId),plan=read(PLANS,[]).find(x=>x.id===planId);if(!plan||!["image/png","image/jpeg","image/webp"].includes(req.file.mimetype)){fs.unlinkSync(req.file.path);return res.status(400).json({error:"Choose a valid plan and PNG/JPG/WEBP receipt"});}const id=uuid(),ext=req.file.mimetype==="image/png"?".png":req.file.mimetype==="image/webp"?".webp":".jpg",receipt=id+ext;fs.renameSync(req.file.path,path.join(RECEIPTS,receipt));const payment={id,userId:req.auth.id,planId,receipt,status:"pending",createdAt:new Date().toISOString()};
  const list=read(PAYMENTS,[]);list.push(payment);write(PAYMENTS,list);res.status(201).json({ok:true,status:payment.status});
});
app.get("/api/admin/payments",auth,admin,(req,res)=>res.json(read(PAYMENTS,[]).map(p=>({...p,user:read(USERS,[]).find(u=>u.id===p.userId)?.email}))));
app.get("/api/admin/payments/:id/receipt",auth,admin,(req,res)=>{const p=read(PAYMENTS,[]).find(x=>x.id===req.params.id);if(!p)return res.status(404).end();const file=path.resolve(RECEIPTS,p.receipt);if(!file.startsWith(RECEIPTS+path.sep)||!fs.existsSync(file))return res.status(404).end();res.sendFile(file);});

app.post("/api/admin/payments/:id/review",auth,admin,(req,res)=>{
  const list=read(PAYMENTS,[]),p=list.find(x=>x.id===req.params.id);if(!p)return res.status(404).end();if(p.status!=="pending")return res.status(409).json({error:"Payment already reviewed"});
  p.status=req.body.approve===true?"approved":"rejected";
  if(p.status==="approved"){const plan=read(PLANS,[]).find(x=>x.id===p.planId);const users=read(USERS,[]),u=users.find(x=>x.id===p.userId);if(!plan||!u)return res.status(409).json({error:"Plan or user not found"});u.plan=plan.name;u.planExpiresAt=new Date(Date.now()+Number(plan.days||30)*86400000).toISOString();u.projectLimit=Number(plan.projectLimit||10);write(USERS,users);}
  write(PAYMENTS,list);res.json({ok:true,status:p.status});
});
app.get("/api/admin/users",auth,admin,(_req,res)=>res.json(read(USERS,[]).map(({passwordHash,...u})=>u)));
app.put("/api/admin/users/:id/plan",auth,admin,(req,res)=>{const users=read(USERS,[]),u=users.find(x=>x.id===req.params.id);if(!u)return res.status(404).json({error:"User not found"});if(req.body.planId==="Free"){u.plan="Free";u.planExpiresAt=null;u.projectLimit=4;}else{const plan=read(PLANS,[]).find(x=>x.id===req.body.planId);if(!plan)return res.status(400).json({error:"Plan not found"});const days=Math.max(1,Math.min(3650,Number(req.body.days)||Number(plan.days)||30));u.plan=plan.name;u.planExpiresAt=new Date(Date.now()+days*86400000).toISOString();u.projectLimit=Number(plan.projectLimit)||10;}write(USERS,users);const {passwordHash,...safe}=u;res.json(safe);});

app.post("/api/admin/plans",auth,admin,(req,res)=>{
  const plans=read(PLANS,[]),plan={id:uuid(),name:clean(req.body.name),price:Math.max(0,Number(req.body.price)||0),days:Math.max(1,Number(req.body.days)||30),projectLimit:Math.max(1,Number(req.body.projectLimit)||10),description:String(req.body.description||"").slice(0,500)};
  if(!plan.name)return res.status(400).json({error:"Plan name required"});plans.push(plan);write(PLANS,plans);res.status(201).json(plan);
});
app.delete("/api/admin/plans/:id",auth,admin,(req,res)=>{write(PLANS,read(PLANS,[]).filter(p=>p.id!==req.params.id));res.json({ok:true});});
app.post("/api/admin/branding",auth,admin,upload.single("image"),(req,res)=>{if(!req.file)return res.status(400).json({error:"Image required"});const ext=path.extname(req.file.originalname).toLowerCase(),kind=["logo","banner","background"].includes(req.body.kind)?req.body.kind:"logo";if(![".png",".jpg",".jpeg",".webp"].includes(ext)){fs.unlinkSync(req.file.path);return res.status(400).json({error:"PNG/JPG/WEBP only"});}const name=kind+"-"+uuid()+ext;fs.renameSync(req.file.path,path.join(ROOT,name));const f=path.join(ROOT,"settings.json"),v=read(f,{});v[kind]="/media/"+name;write(f,v);res.json({ok:true,kind,url:v[kind]});});
app.use("/app/:id",async(req,res)=>{
 const project=read(PROJECTS,[]).find(x=>x.id===req.params.id);
 if(!project||project.isStatic)return res.status(404).send("App not found");
 if(!project.containerId||project.status!=="running")return res.status(503).send("Project is stopped");
 try{
  const info=await docker.getContainer(project.containerId).inspect();
  const networks=info.NetworkSettings?.Networks||{};
  const network=networks[RUNNER_NETWORK]||Object.values(networks)[0];
  if(!network?.IPAddress)return res.status(502).send("Runner network unavailable");
  const upstream=http.request({hostname:network.IPAddress,port:8080,path:req.url||"/",method:req.method,headers:{...req.headers,host:network.IPAddress+":8080"}},response=>{
   res.status(response.statusCode||502);
   for(const [key,value] of Object.entries(response.headers))if(value!==undefined)res.setHeader(key,value);
   response.pipe(res);
  });
  upstream.on("error",()=>{if(!res.headersSent)res.status(502).send("App must listen on 0.0.0.0:8080");else res.end();});
  req.pipe(upstream);
 }catch(error){res.status(502).send("Unable to reach project: "+error.message);}
});
app.get("/site/:id/*",(req,res)=>{const p=read(PROJECTS,[]).find(x=>x.id===req.params.id&&x.isStatic);if(!p)return res.status(404).send("Site not found");const source=projectDir(p),root=fs.existsSync(path.join(source,"dist","index.html"))?path.join(source,"dist"):fs.existsSync(path.join(source,"build","index.html"))?path.join(source,"build"):source,rel=req.params[0]||"index.html",target=path.resolve(root,rel);if(target!==root&&!target.startsWith(root+path.sep))return res.status(400).end();rejectSymlinkPath(root,target);let file=target;if(!fs.existsSync(file)||fs.statSync(file).isDirectory())file=path.join(root,"index.html");rejectSymlinkPath(root,file);if(!fs.existsSync(file))return res.status(404).send("index.html not found");res.sendFile(file);});
app.use("/uploads",express.static(RECEIPTS));
app.use(express.static(PUBLIC_DIR));
app.use((err,_req,res,_next)=>{console.error(err);res.status(500).json({error:"Internal server error"});});
const port=Number(process.env.PORT)||3000;
app.listen(port,"0.0.0.0",()=>console.log("GAMING XBM2K HOSTING WEB listening on "+port));
