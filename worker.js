// ROBRUN: contor "Users Online" (Cloudflare Worker + Durable Object cu WebSocket hibernation).
// Nu stochează IP-uri sau date personale: fiecare browser/aplicație trimite doar un id aleator.
import {DurableObject} from "cloudflare:workers";

const JSON_HEADERS={"content-type":"application/json","access-control-allow-origin":"*","cache-control":"no-store"};

export class Presence extends DurableObject{
  constructor(ctx,env){
    super(ctx,env);
    // răspunde la "ping" fără să trezească obiectul (cost minim)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping","pong"));
  }
  count(exclude){
    const ids=new Set();
    for(const ws of this.ctx.getWebSockets()){
      if(ws===exclude||ws.readyState!==1)continue;
      const a=ws.deserializeAttachment();
      ids.add(a&&a.id?a.id:Math.random());
    }
    return ids.size;
  }
  broadcast(exclude){
    const msg=JSON.stringify({online:this.count(exclude)});
    for(const ws of this.ctx.getWebSockets()){
      if(ws===exclude||ws.readyState!==1)continue;
      try{ws.send(msg)}catch(e){}
    }
  }
  async fetch(req){
    if(req.headers.get("Upgrade")!=="websocket")
      return new Response(JSON.stringify({online:this.count()}),{headers:JSON_HEADERS});
    const id=(new URL(req.url).searchParams.get("id")||"").slice(0,40).replace(/[^\w-]/g,"")||crypto.randomUUID();
    const pair=new WebSocketPair(),client=pair[0],server=pair[1];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({id});
    this.broadcast();
    return new Response(null,{status:101,webSocket:client});
  }
  webSocketMessage(ws,msg){
    if(msg==="count")ws.send(JSON.stringify({online:this.count()}));
  }
  webSocketClose(ws,code){
    try{ws.close(code>=1000&&code<5000&&code!==1005&&code!==1006?code:1000)}catch(e){}
    this.broadcast(ws);
  }
  webSocketError(ws){this.broadcast(ws)}
}

export default{
  async fetch(req,env){
    const u=new URL(req.url);
    if(u.pathname==="/api/online"){
      if(req.method==="OPTIONS")return new Response(null,{headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET","access-control-allow-headers":"*"}});
      const stub=env.PRESENCE.get(env.PRESENCE.idFromName("global"));
      return stub.fetch(req);
    }
    return env.ASSETS.fetch(req);
  }
};
