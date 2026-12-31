/** Only known internal resource namespaces and opaque identifiers. */
const resourceId=/^[A-Za-z0-9_-]{1,128}$/;
export function notificationDeepLink(linkTab?:string):string|null {
  if(!linkTab)return null;
  const split=linkTab.indexOf(":");
  if(split<0)return null;
  const kind=linkTab.slice(0,split),id=linkTab.slice(split+1);
  if(!resourceId.test(id))return null;
  if(kind==="messages")return "/messages?c="+encodeURIComponent(id);
  if(kind==="assistance")return "/assistance?c="+encodeURIComponent(id);
  if(kind==="protection")return "/formation-accompagnee/"+encodeURIComponent(id);
  return null;
}
export function privateNotificationLink(linkTab?:string):boolean {
  return !!linkTab&&/^(messages|assistance|protection):/.test(linkTab);
}

