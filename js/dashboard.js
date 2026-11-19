/* Ou Meul Stock 2.0: owner-only, read-only management dashboard. No Firestore writes. */
(function () {
"use strict";
const $=s=>document.querySelector(s);
let days=[], subscribed=false, error="";
const numeric=n=>typeof n==="number"&&Number.isFinite(n);
const money=n=>n==null?"—":"R "+n.toLocaleString("en-ZA",{minimumFractionDigits:2,maximumFractionDigits:2});
const pct=n=>n==null?"—":n.toLocaleString("en-ZA",{maximumFractionDigits:1})+"%";
const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+"T12:00:00"));
const formatDate=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
const dateFrom=s=>new Date(Number(s.slice(0,4)),Number(s.slice(5,7))-1,Number(s.slice(8,10)),12);
function periodBounds(date,period){
 const end=dateFrom(date),start=new Date(end);
 if(period==="month")start.setDate(1);
 else if(period==="week")start.setDate(end.getDate()-((end.getDay()+6)%7));
 return {from:formatDate(start),to:date};
}
const sum=(arr,key)=>{const values=arr.map(d=>d[key]).filter(numeric);return values.length?values.reduce((a,b)=>a+b,0):null;};
function tile(label,value,desc){
 const el=document.createElement("div");el.className="tile";
 for(const [cls,txt] of [["lbl",label],["v",value],["sub",desc]]){
 const child=document.createElement("div");child.className=cls;child.textContent=txt;el.append(child);}
 return el;
}
function render(){
 const root=$("#dashKpis");if(!root)return;root.replaceChildren();
 const msg=$("#dashMessage"), dateInput=$("#dashDate"),coverage=$("#dashCoverage");
 if(error){msg.hidden=false;msg.textContent=error;coverage.textContent="";return;}
 if(!dateInput.value&&days.length)dateInput.value=days.map(d=>d.date).sort().at(-1);
 if(!validDate(dateInput.value)){msg.hidden=false;msg.textContent="No GAAP daily reports have been loaded yet.";coverage.textContent="No reporting period available.";return;}
 const {from,to}=periodBounds(dateInput.value,$("#dashPeriod").value);
 const selected=days.filter(d=>validDate(d.date)&&d.date>=from&&d.date<=to);
 const expected=Math.round((dateFrom(to)-dateFrom(from))/86400000)+1;
 coverage.textContent=selected.length+" of "+expected+" calendar days loaded ("+from+" to "+to+")."+(selected.length<expected?" Some reports are missing; totals may be incomplete.":"");
 if(!selected.length){msg.hidden=false;msg.textContent="No GAAP daily reports found for this period.";return;}
 msg.hidden=true;
 const sales=sum(selected,"actualSales"),cost=sum(selected,"cos"),profit=sum(selected,"gp");
 const hours=selected.map(d=>(d.staff||[]).find(s=>s.role==="Total")?.hours).filter(numeric);
 const totalHours=hours.length?hours.reduce((a,b)=>a+b,0):null;
 [["Net sales (excl. VAT)",money(sales),"GAAP actual sales"],
 ["GAAP cost of sales",money(cost),"Combined food and beverage"],
 ["Cost of sales %",sales>0&&cost!=null?pct(cost/sales*100):"—","Cost / net sales"],
 ["GAAP gross profit",money(profit),"GAAP reported value"],
 ["Gross margin",sales>0&&profit!=null?pct(profit/sales*100):"—","Profit / net sales"],
 ["GAAP wastage",money(sum(selected,"wastage")),"May already be included in cost of sales"],
 ["Staff hours",totalHours==null?"—":totalHours.toLocaleString("en-ZA",{maximumFractionDigits:1}),"Hours, not wage expense"],
 ["Stock adjustments",money(sum(selected,"stockVar")),"May affect cost of sales"]].forEach(([a,b,c])=>root.append(tile(a,b,c)));
}
function init(backend){
 if(!backend.user.isOwner||subscribed)return;
 subscribed=true;$("#dashPeriod").addEventListener("change",render);$("#dashDate").addEventListener("change",render);
 backend.db.collection("daily").limit(400).onSnapshot(snap=>{days=snap.docs.map(d=>({id:d.id,...d.data()})).filter(d=>validDate(d.date));error="";render();},
 err=>{error="Could not read GAAP daily reports: "+(err.code||err.message||"unknown error");render();});
}
window.OM_DASHBOARD={init,render,periodBounds};
})();