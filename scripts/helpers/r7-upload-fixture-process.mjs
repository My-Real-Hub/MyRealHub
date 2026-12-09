import http from 'node:http';
// Two independent processes exercise the same public RPC admission boundary.
// Credentials arrive over IPC and are never printed or written.
process.once('message',async config=>{
 const server=http.createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const input=JSON.parse(Buffer.concat(chunks).toString());
   if(!['reserve_image_upload','submit_platform_feedback_once'].includes(input.name))throw Error('Unsupported fixture RPC');
   const upstream=await fetch(config.api+'/rest/v1/rpc/'+input.name,{method:'POST',headers:{
    apikey:config.key,Authorization:'Bearer '+config.token,'Content-Type':'application/json'},body:JSON.stringify(input.args)});
   const body=await upstream.text();res.writeHead(upstream.status,{'Content-Type':'application/json'});res.end(body);
  }catch{res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":"fixture_unavailable"}');}
 });
 server.listen(0,'127.0.0.1',()=>process.send({pid:process.pid,port:server.address().port}));
 process.on('message',message=>{if(message.type==='stop')server.close(()=>process.exit(0));});
 process.on('disconnect',()=>server.close(()=>process.exit(0)));
});

