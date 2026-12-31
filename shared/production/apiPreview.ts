// The opaque frame has no network access. Only requests to relative
// JSON endpoints can reach the disposable process. The session key and
// checkout identity stay in Factory, outside both frames.
export const apiPreview = `<script>
(() => {
  function send(request) {
    return new Promise((resolve, reject) => {
      const {port1,port2}=new MessageChannel()
      const timer=setTimeout(()=>{port1.close();reject(new Error('Preview unavailable'))},6000)
      port1.onmessage=event=>{
        clearTimeout(timer)
        port1.close()
        resolve(event.data)
      }
      window.parent.parent.postMessage({kind:'factory-api',request},'*',[port2])
    })
  }
  window.fetch=async (resource,options) => {
    const request=new Request(resource instanceof Request ? resource : new URL(resource,'https://qa.invalid/'),options)
    const url=new URL(request.url)
    if(url.origin!=='https://qa.invalid'||!url.pathname.startsWith('/api/'))throw new TypeError('Unavailable in preview')
    request.signal.throwIfAborted()
    const data={
      path:url.pathname+url.search,
      method:request.method,
      key:request.headers.get('idempotency-key')||undefined,
      body:request.body?await request.text():undefined
    }
    const result=await send(data)
    request.signal.throwIfAborted()
    if(!result)throw new TypeError('Preview unavailable')
    return new Response([204,205].includes(result.status)?null:result.body,{status:result.status,headers:{'Content-Type':'application/json'}})
  }
})()
</script>`
