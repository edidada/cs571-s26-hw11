async (page) => {
 const context=await page.context().browser().newContext({recordVideo:{dir:'output/playwright/video',size:{width:1280,height:800}}});
 page=await context.newPage();
 let checks=0,loggedIn=false,posted=0,sequence=0;
 const errors=[],requests=[],outputs=[];
 const assert=(ok,label)=>{if(!ok)throw new Error(label);checks++;};
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{
  window.__fetches=[];
  const real=window.fetch;
  window.fetch=(url,options={})=>{window.__fetches.push({url:String(url),credentials:options.credentials});return real(url,options);};
 });
 await page.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({path:'node_modules/bootstrap/dist/css/bootstrap.min.css',contentType:'text/css'}));
 const rooms=['Alpha & Friends','Beta Room'];
 await page.route('https://cs571api.cs.wisc.edu/**',async route=>{
  try {
   const req=route.request(),raw=req.url(),query=raw.split('?')[1]||'';
   const url={pathname:raw.split('?')[0],search:query?'?'+query:'',searchParams:{has:key=>query.split('&').some(part=>part.split('=')[0]===key),get:key=>decodeURIComponent((query.split('&').find(part=>part.split('=')[0]===key)||'=').split('=').slice(1).join('='))}};
   if(url.pathname.endsWith('badgerguard.js'))return route.fulfill({contentType:'application/javascript',body:'window.CS571={getBadgerId:()=>"fixture-only"};'});
   const reply=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
   assert(req.headers()['x-cs571-id']==='fixture-only','API identity');
   requests.push({path:url.pathname,method:req.method(),query:url.search});
   if(url.pathname.endsWith('/ai/responses')){
    const data=req.postDataJSON(),messages=data.messages;
    const defs=data.tools;
    assert(defs.length===7,'seven tools');
    for(const name of ['get_messages','create_post'])assert(JSON.stringify(defs.find(t=>t.name===name).parameters.properties.chatroom.enum)===JSON.stringify(rooms),'dynamic room enum '+name);
    assert(messages.every(m=>!String(m.content||'').includes('1234567')),'no credentials sent to AI');
    const intent=messages.filter(m=>m.role==='user').at(-1).content;
    const call=(name,args={})=>({call_id:'call_'+(++sequence),name,arguments:args});
    if(messages.at(-1).type==='function_call_output'){
     const result=messages.at(-1);
     const original=messages.find(m=>m.type==='function_call'&&m.call_id===result.call_id);
     assert(!!original&&typeof result.output==='string','matching call ID and string output');
     outputs.push({intent,output:result.output});
     if(intent==='loop')return reply({tool_calls:[call('whoami')]});
     return reply({msg:'Result '+intent+': '+result.output});
    }
    if(intent==='rooms')return reply({tool_calls:[call('get_chatrooms')]});
    if(['register','login','logout'].includes(intent))return reply({tool_calls:[call(intent)]});
    if(intent==='who')return reply({tool_calls:[call('whoami')]});
    if(intent==='multi')return reply({tool_calls:[call('whoami'),call('get_chatrooms')]});
    if(intent==='unknown')return reply({tool_calls:[call('not_a_tool')]});
    if(intent==='loop')return reply({tool_calls:[call('whoami')]});
    if(intent.startsWith('latest'))return reply({tool_calls:[call('get_messages',{...(intent.includes('room')?{chatroom:rooms[0]}:{}),n:parseInt(intent.split(' ')[1])})]});
    if(intent==='invalidroom')return reply({tool_calls:[call('get_messages',{chatroom:'Not a room'})]});
    if(intent==='post'||intent==='cancel'||intent==='guestpost')return reply({tool_calls:[call('create_post',{chatroom:rooms[0],title:'Fixture proposed title',content:'Fixture proposed body'})]});
    return reply({msg:'Thanks for a great semester!'});
   }
   assert(url.pathname.includes('/hw11/chat/'),'only expected chat API');
   const endpoint=url.pathname.split('/').at(-1);
   if(endpoint==='chatrooms')return reply(rooms);
   if(endpoint==='whoami')return reply(loggedIn?{isLoggedIn:true,user:{username:'fixture'}}:{isLoggedIn:false});
   if(['login','register'].includes(endpoint)){
    assert(req.method()==='POST','UI authentication POST');
    const data=req.postDataJSON();assert(data.username==='fixture'&&data.pin==='1234567','credentials sent through UI only');
    loggedIn=true;return reply({msg:'Authenticated',user:{username:'fixture'}});
   }
   if(endpoint==='logout'){loggedIn=false;return reply({msg:'Logged out'});}
   if(endpoint==='messages'&&req.method()==='GET'){
    assert(!url.searchParams.has('page'),'no legacy pagination');
    if(url.searchParams.has('chatroom'))assert(url.searchParams.get('chatroom')===rooms[0],'room query encoded');
    return reply({messages:Array.from({length:10},(_,i)=>({id:i+1,title:'Fixture message '+(i+1),content:'Body',poster:'fixture',created:'2026-03-23T12:00:00Z',chatroom:rooms[0]}))});
   }
   if(endpoint==='messages'&&req.method()==='POST'){
    assert(loggedIn,'post requires login');
    assert(req.postDataJSON().title==='Fixture proposed title'&&req.postDataJSON().content==='Fixture proposed body','confirmed proposal exactly preserved');
    posted++;return reply({msg:'Successfully posted message!',id:99});
   }
   throw new Error('Unexpected fixture route '+req.method()+' '+url.pathname);
  } catch(e){errors.push('Fixture: '+e.message);await route.abort().catch(()=>{});}
 });
 await page.goto('__ROOT__');
 const input=page.getByRole('textbox',{name:'Type and submit to send a message.'});
 const send=page.getByRole('button',{name:'Send',exact:true});
 async function ask(intent){await page.waitForTimeout(600);await input.fill(intent);await send.click();}
 async function done(intent){await page.waitForFunction(()=>!document.querySelector('button[type=submit]').disabled);await page.locator('.assistant-message').filter({hasText:'Result '+intent+':'}).last().waitFor();assert(await send.isEnabled(),'loop completed '+intent);await page.waitForTimeout(600);}
 async function auth(name){await page.getByRole('button',{name,exact:true}).click();const dialog=page.getByRole('dialog');await dialog.getByLabel('Username',{exact:true}).fill('fixture');await dialog.getByLabel('7-Digit PIN',{exact:true}).fill('1234567');if(name==='Register')await dialog.getByLabel('Confirm 7-Digit PIN',{exact:true}).fill('1234567');await dialog.getByRole('button',{name,exact:true}).click();await dialog.waitFor({state:'hidden'});}
 await ask('rooms');await done('rooms');assert(outputs.at(-1).output.includes(rooms[0]),'chatroom result');
 await ask('register');await done('register');assert(outputs.at(-1).output.includes('Register button'),'register UI guidance');
 await auth('Register');
 await ask('post');const dialog=page.getByRole('dialog');await dialog.getByText('Fixture proposed title',{exact:false}).waitFor();assert(posted===0,'no write before confirmation');await page.waitForTimeout(600);await page.screenshot({path:'output/playwright/confirmation.png',fullPage:true});await dialog.getByRole('button',{name:'Confirm',exact:true}).click();await done('post');assert(posted===1,'one confirmed post');
 await ask('latest 3 room');await done('latest 3 room');assert(JSON.parse(outputs.at(-1).output).messages.length===3,'three latest room messages');
 await ask('logout');await done('logout');assert(outputs.at(-1).output.includes('Logout button'),'logout UI guidance');
 await page.getByRole('button',{name:'Logout',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Logout',exact:true}).click();await page.getByRole('dialog').waitFor({state:'hidden'});
 await ask('latest 10');await done('latest 10');assert(JSON.parse(outputs.at(-1).output).messages.length===10,'all rooms latest ten');
 await ask('guestpost');await done('guestpost');assert(posted===1&&outputs.at(-1).output.includes('Login'),'guest cannot post');
 await ask('login');await done('login');assert(outputs.at(-1).output.includes('Login button'),'login UI guidance');await auth('Login');
 await ask('post');await dialog.getByRole('button',{name:'Confirm',exact:true}).click();await done('post');assert(posted===2,'second confirmed post');
 await ask('latest 5');await done('latest 5');assert(JSON.parse(outputs.at(-1).output).messages.length===5,'five messages');
 await ask('Thanks for a great semester Bucky!');await page.getByText('Thanks for a great semester!',{exact:true}).waitFor();checks++;
 await ask('cancel');await dialog.getByRole('button',{name:'Cancel',exact:true}).click();await done('cancel');assert(posted===2&&outputs.at(-1).output.includes('cancelled'),'cancel produces no write');
 await ask('latest 20');await done('latest 20');assert(JSON.parse(outputs.at(-1).output).messages.length===10,'over-limit truncates to ten');
 await ask('latest 1 room');await done('latest 1 room');assert(JSON.parse(outputs.at(-1).output).messages.length===1,'one message');
 await ask('unknown');await done('unknown');assert(outputs.at(-1).output.includes('Unknown tool'),'unknown tool error result');
 await ask('invalidroom');await done('invalidroom');assert(outputs.at(-1).output.includes('Unknown chatroom'),'room enum enforced');
 await ask('multi');await done('multi');
 await ask('loop');await page.getByText('I reached the tool-call limit. Please send another message to continue.',{exact:true}).waitFor();checks++;
 assert(await page.locator('.developer-message,.function_call-message,.function_call_output-message').count()===0,'protocol invisible');
 const fetches=await page.evaluate(()=>window.__fetches);
 assert(fetches.filter(r=>r.url.includes('/chat/')).every(r=>r.credentials==='include'),'chat cookie credentials');
 assert(errors.length===0,'no runtime errors '+errors.join(';'));
 await page.screenshot({path:'output/playwright/final.png',fullPage:true});
 const video=page.video();await context.close();await video.saveAs('output/playwright/hw11-demo.webm');
 return {marker:'HW11_BROWSER_CHECKS_PASSED',checks,posted,api:'explicit fixtures',real_api:'NOT VERIFIED',canvas_kaltura:'NOT SUBMITTED'};
}
