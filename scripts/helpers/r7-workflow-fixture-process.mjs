import { createServer } from 'node:http';

// Test-only loopback adapter for actual authenticated PostgREST business RPCs.
let server;
process.once('message', async config => {
  if (config?.type !== 'start' || config.api !== 'http://127.0.0.1:55721') process.exit(1);
  server=createServer(async(request,response)=>{
    try{
      let raw='';for await(const chunk of request){raw+=chunk.toString();if(raw.length>4096){response.writeHead(413).end();return;}}
      const input=JSON.parse(raw);
      const inquiry=request.url==='/inquiry';
      if(request.method!=='POST'||(!inquiry&&request.url!=='/message')){response.writeHead(404).end();return;}
      const name=inquiry?'create_inquiry_submission':'send_contact_request_message_once';
      const args=inquiry?{target_submission_id:input.operationId,target_provider_profile_id:config.providerId,
        target_sender_name:'Isolated customer',target_sender_email:'reply@example.invalid',
        target_subject:'R7 quota fixture',target_message:'Original inquiry'}:
        {target_operation_id:input.operationId,target_contact_request_id:input.requestId,message_body:input.text||'Original reply'};
      const upstream=await fetch(config.api+'/rest/v1/rpc/'+name,{method:'POST',signal:AbortSignal.timeout(7000),
        headers:{apikey:config.key,Authorization:'Bearer '+config.token,'Content-Type':'application/json'},body:JSON.stringify(args)});
      const data=await upstream.json();
      if(input.dropResponse&&upstream.ok){response.destroy();return;}
      response.writeHead(upstream.status,{'Content-Type':'application/json'}).end(JSON.stringify(data));
    }catch{if(!response.destroyed)response.writeHead(503,{'Content-Type':'application/json'}).end('{"code":"fixture_unavailable"}');}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  process.send({type:'ready',pid:process.pid,port:server.address().port});
});
process.on('message',message=>{if(message?.type==='stop')server?.close(()=>process.exit(0));});
process.on('disconnect',()=>server?server.close(()=>process.exit(0)):process.exit(0));
