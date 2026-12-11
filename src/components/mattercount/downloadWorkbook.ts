/** Download a generated workbook only in response to the user's action. */
export function downloadWorkbook(name:string,bytes:Uint8Array<ArrayBuffer>){
 const u=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
 const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1000);
}
