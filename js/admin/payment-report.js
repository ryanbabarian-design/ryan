/** Read-only payment request: approval, actual payout, and printing are separate. */
const str=v=>String(v??'').trim();
const esc=v=>str(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=v=>new Intl.NumberFormat('ko-KR').format(v);
const won=v=>fmt(v)+'원';
const amount=p=>p?.award_amount==null||str(p.award_amount)===''?null:Number(p.award_amount);
export const isPaymentQueue=q=>q==='payment'||q==='paid';
export function isPayable(p){
 const n=amount(p);
 return !!(p?.id&&str(p.proposal_no)&&str(p.proposer_name)&&!p.deleted_at&&p.is_deleted!==true&&p.status==='심사완료'&&p.ceo_submission_status==='승인완료'&&['미지급','예정'].includes(p.payment_status)&&['채택','건수처리'].includes(p.review_result)&&Number.isSafeInteger(n)&&n>0);
}
export function isPaid(p){return !!(p?.id&&!p.deleted_at&&p.is_deleted!==true&&p.status!=='삭제'&&p.payment_status==='완료');}
export function paymentSignature(p){return JSON.stringify([str(p.id),str(p.proposal_no),str(p.received_date),str(p.title),str(p.proposer_name),str(p.department),str(p.employee_id||p.proposer_id),str(p.proposer_employee_no||p.employee_no),p.review_result,p.ceo_submission_status,p.payment_status,amount(p),str(p.updated_at)]);}
export function paymentTotal(rows){return rows.reduce((sum,p)=>sum+(Number.isSafeInteger(amount(p))&&amount(p)>=0?amount(p):0),0);}
export function validatePaymentSelection(selected,fresh,queue){
 if(!Array.isArray(selected)||!selected.length||!Array.isArray(fresh)||!isPaymentQueue(queue))throw Error('인쇄할 지급내역을 선택하세요.');
 const byId=new Map(fresh.map(p=>[str(p.id),p])), seen=new Set(), eligible=queue==='payment'?isPayable:isPaid;
 return selected.map(old=>{
   const id=str(old.id),p=byId.get(id);
   if(seen.has(id)||!p||!eligible(p)||paymentSignature(p)!==paymentSignature(old))throw Error('지급 상태 또는 금액이 변경되었습니다. 새로고침 후 다시 선택하세요.');
   if(!Number.isSafeInteger(amount(p))||amount(p)<0)throw Error('포상금이 확인되지 않은 자료가 있습니다. 인쇄 전 원본을 확인하세요.');
   seen.add(id);return p;
 });
}
export function paymentTableMarkup(rows,queue){
 const pending=queue==='payment';
 const total=paymentTotal(rows);
 return `<section class="aw-payment" aria-label="${pending?'지급대기':'지급완료'} 목록">
 <div class="aw-payment-summary"><div><small>${pending?'지급 요청 대상':'지급완료 기록'}</small><strong>${rows.length}건</strong></div><div><small>${pending?'지급 요청 합계':'기록된 지급액 합계'}</small><strong>${won(total)}</strong></div><div><small>선택 건수 / 금액</small><strong data-payment-selection>${rows.length}건 · ${won(total)}</strong></div></div>
 <p class="aw-payment-note">${pending?'대표이사 승인완료 + 채택/건수처리 + 포상금 0원 초과 + 미지급/예정인 건만 포함합니다. 인쇄는 지급 요청이며 지급완료 처리가 아닙니다.':'실제 지급완료로 저장된 기존 기록입니다. 신규 지급요청에 포함하지 않습니다.'} 현재 검색조건의 전체 ${rows.length}건을 표시합니다.</p>
 <div class="aw-payment-toolbar"><label><input type="checkbox" data-payment-all checked ${rows.length?'':'disabled'}> 현재 조건 전체 선택</label><button type="button" class="aw-button aw-primary" data-ws-payment-print ${rows.length?'':'disabled'}>${pending?'경영실 제출용 지급 요청서 인쇄':'지급완료 내역 인쇄'}</button></div>
 ${rows.length?`<div class="aw-table-scroll"><table class="aw-payment-table"><thead><tr><th>선택</th><th>접수번호 · 제안명</th><th>부서 · 제안자</th><th>심사결과</th><th>대표승인</th><th>지급상태</th><th>포상금</th></tr></thead><tbody>${rows.map(p=>`<tr><td><input type="checkbox" data-payment-id="${esc(p.id)}" checked aria-label="${esc(p.proposal_no)} 선택"></td><td><small>${esc(p.proposal_no)}</small><button type="button" class="aw-title-link" data-ws-go="detail/${esc(encodeURIComponent(p.proposal_no))}">${esc(p.title||'제목 미등록')}</button></td><td><strong>${esc(p.proposer_name)}</strong><small>${esc(p.department)}</small></td><td>${esc(p.review_result)}</td><td>${p.ceo_submission_status==='승인완료'?'승인완료':'기존 지급기록'}</td><td>${esc(p.payment_status)}</td><td class="aw-payment-amount">${won(amount(p)||0)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="aw-empty">해당 조건의 지급내역이 없습니다.</div>'}</section>`;
}

/** Group the exact selected proposals by receipt department/name and recorded employee identity.
 * Do not combine conflicting employee IDs or guess an identity that is missing. */
export function paymentRecipients(rows){
 const groups=new Map();
 for(const p of rows){
   const department=str(p.department)||'부서 미등록',name=str(p.proposer_name)||'성명 미등록';
   const employeeNo=str(p.proposer_employee_no||p.employee_no),employeeId=str(p.employee_id||p.proposer_id);
   const identity=employeeNo?'no:'+employeeNo:employeeId?'id:'+employeeId:'unverified';
   const key=JSON.stringify([department,name,identity]);
   const g=groups.get(key)||{department,name,employeeNo,identity,count:0,amount:0,numbers:[]};
   g.count++;g.amount+=amount(p);g.numbers.push(str(p.proposal_no));groups.set(key,g);
 }
 const result=[...groups.values()].sort((a,b)=>a.department.localeCompare(b.department,'ko')||a.name.localeCompare(b.name,'ko')||a.identity.localeCompare(b.identity));
 for(const g of result){
   g.numbers.sort((a,b)=>a.localeCompare(b,'ko',{numeric:true}));
   g.identityConflict=result.some(other=>other!==g&&other.department===g.department&&other.name===g.name);
 }
 return result;
}
function receiptMarkup(rows,{scope,date}){
 const recipients=paymentRecipients(rows);
 return `<section class="receipt-section" aria-label="개인별 포상금 수령 확인서">
 <div class="receipt-header"><div><div class="brand">하나금속</div><h1>제안 포상금 수령 확인서</h1><p class="meta">${esc(scope)} · 출력 기준 ${esc(date)} (한국시간)</p></div><div class="receipt-manager">지급 담당자: __________________</div></div>
 <p class="receipt-instruction">본인은 아래 기재된 제안 포상금을 실제로 수령하였음을 확인하며, 수령일과 서명을 직접 기재합니다.</p>
 <div class="totals"><span>수령 확인 <strong>${recipients.length}명</strong></span><span>대상 <strong>${rows.length}건</strong></span><span>총 지급 예정액 <b>${won(paymentTotal(rows))}</b></span></div>
 <table class="receipts"><colgroup><col style="width:4%"><col style="width:12%"><col style="width:10%"><col style="width:26%"><col style="width:6%"><col style="width:13%"><col style="width:13%"><col style="width:16%"></colgroup>
 <thead><tr><th>No.</th><th>부서</th><th>성명</th><th>대상 접수번호</th><th>건수</th><th>수령금액(원)</th><th>수령일</th><th>수령인 서명</th></tr></thead>
 <tbody>${recipients.map((g,i)=>`<tr class="receipt-person"><td class="center">${i+1}</td><td>${esc(g.department)}</td><td><strong>${esc(g.name)}</strong>${g.employeeNo?`<small class="receipt-id">사번 ${esc(g.employeeNo)}</small>`:''}${g.identityConflict?'<small class="receipt-id">동일 성명 확인</small>':''}</td><td class="receipt-nos">${esc(g.numbers.join(', '))}</td><td class="center">${g.count}</td><td class="num"><strong>${fmt(g.amount)}</strong></td><td class="receipt-date"></td><td class="receipt-signature"></td></tr>`).join('')}
 <tr class="sum"><td colspan="4" class="center">합계</td><td class="center">${rows.length}</td><td class="num">${fmt(paymentTotal(rows))}</td><td colspan="2"></td></tr></tbody></table>
 <p class="foot">※ 동일 부서·성명 및 확인된 직원 식별정보 기준으로 선택한 제안의 포상금을 합산했습니다. 동명이인이나 부서 이동이 있는 경우 지급대장과 대조하세요. 실제 수령한 뒤에만 서명하고, 일부만 지급한 경우 해당 건만 다시 선택해 출력하세요. 수령 확인서 인쇄는 시스템 지급완료 처리가 아닙니다.</p>
 </section>`;
}

export function paymentPrintMarkup(rows,{queue='payment',scope='',asOf=new Date(),author=''}={}){
 if(!rows.length)throw Error('인쇄할 지급내역이 없습니다.');
 const pending=queue==='payment', title=pending?'제안 포상금 지급 요청서':'제안 포상금 지급완료 내역서';
 const date=new Date(asOf).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'});
 const sorted=[...rows].sort((a,b)=>str(a.department).localeCompare(str(b.department),'ko')||str(a.proposer_name).localeCompare(str(b.proposer_name),'ko')||str(a.proposal_no).localeCompare(str(b.proposal_no),'ko',{numeric:true}));
 const groups=new Map();
 for(const p of sorted){const dept=str(p.department)||'부서 미등록';const g=groups.get(dept)||{count:0,amount:0};g.count++;g.amount+=amount(p);groups.set(dept,g);}
 return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${title}</title><style>
 @page{size:A4 landscape;margin:12mm}*{box-sizing:border-box}body{font-family:"Malgun Gothic","맑은 고딕",Arial,sans-serif;color:#172334;margin:0;background:#f3f5f7;font-size:11px}main{max-width:1120px;margin:16px auto;background:#fff;padding:24px}header{border-bottom:2px solid #192c43;padding-bottom:10px;display:flex;justify-content:space-between;align-items:flex-end;gap:16px}h1{font-size:23px;letter-spacing:1px;margin:6px 0}h2{font-size:14px;margin:14px 0 5px}p{margin:5px 0;line-height:1.45}.brand{font-size:14px;font-weight:bold}.meta{color:#526477}.sign{border-collapse:collapse;min-width:165px}.sign td,.sign th{border:1px solid #98a7b7;text-align:center;padding:6px}.sign td{height:35px}.totals{display:flex;gap:25px;align-items:center;margin:12px 0;background:#eef2f6;border:1px solid #ced8e3;padding:9px 12px}.totals strong{font-size:16px}.totals b{font-size:20px}.details,.summary{border-collapse:collapse;width:100%;table-layout:fixed}.details th,.details td,.summary th,.summary td{border:1px solid #bdc8d3;padding:5px 6px;overflow-wrap:anywhere;line-height:1.4}.details th,.summary th{background:#eaf0f5;font-weight:700}.num{text-align:right;white-space:nowrap}.center{text-align:center}.sum{background:#f1f5f9;font-weight:bold}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}.toolbar{padding:12px;text-align:right;background:#fff;border-bottom:1px solid #ddd;position:sticky;top:0}.toolbar button{font:inherit;font-size:14px;padding:8px 16px;margin:0 4px;cursor:pointer} .summary{max-width:500px}.receipt-section{margin-top:30px;padding-top:18px;border-top:2px solid #192c43}.receipt-header{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:2px solid #192c43;padding-bottom:10px}.receipt-header h1{margin:5px 0}.receipt-manager{font-size:12px;padding-bottom:6px;white-space:nowrap}.receipt-instruction{margin:12px 0;font-size:12px;font-weight:600}.receipts{width:100%;border-collapse:collapse;table-layout:fixed}.receipts th,.receipts td{border:1px solid #aebbc8;padding:5px 7px;overflow-wrap:anywhere;line-height:1.5}.receipts th{background:#eaf0f5;font-size:11px}.receipts .receipt-person td{height:11mm;vertical-align:middle}.receipts .receipt-date,.receipts .receipt-signature{background:#fff}.receipt-nos{font-size:10px;line-height:1.5}.receipt-id{display:block;font-size:9px;color:#526477}.receipt-section .totals{margin:9px 0}.receipt-section .foot{margin-top:10px}.foot{color:#526477;margin-top:10px;font-size:10px}@media print{body{background:#fff}main{margin:0;padding:0;max-width:none}.toolbar{display:none}.receipt-section{break-before:page;page-break-before:always;border-top:0;margin:0;padding:0}.receipt-person td{height:11mm}.receipt-section .totals{break-inside:avoid}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
 </style></head><body><div class="toolbar"><button id="payPrint" type="button">인쇄 / PDF 저장</button><button id="payClose" type="button">닫기</button></div><main><header><div><div class="brand">하나금속</div><h1>${title}</h1><p class="meta">${esc(scope)} · 출력 기준 ${esc(date)} (한국시간)${author?' · 작성자 '+esc(author):''}</p><p>${pending?'수신: 경영실 · 아래 제안의 포상금 지급을 요청합니다.':'지급완료로 저장된 자료의 조회 내역입니다.'}</p></div><table class="sign"><tr><th>작성</th><th>경영실 확인</th></tr><tr><td></td><td></td></tr></table></header>
 <div class="totals"><span>대상 <strong>${rows.length}건</strong></span><span>${pending?'지급 요청 합계':'지급 완료 합계'} <b>${won(paymentTotal(rows))}</b></span></div>
 <h2>제안별 지급 명세</h2><table class="details"><colgroup><col style="width:4%"><col style="width:10%"><col style="width:11%"><col style="width:9%"><col style="width:40%"><col style="width:12%"><col style="width:14%"></colgroup><thead><tr><th>No.</th><th>접수번호</th><th>부서</th><th>성명</th><th>제안명</th><th>심사결과</th><th>포상금(원)</th></tr></thead><tbody>${sorted.map((p,i)=>`<tr><td class="center">${i+1}</td><td class="center">${esc(p.proposal_no)}</td><td>${esc(p.department)}</td><td>${esc(p.proposer_name)}</td><td>${esc(p.title)}</td><td class="center">${esc(p.review_result)}</td><td class="num">${fmt(amount(p))}</td></tr>`).join('')}<tr class="sum"><td colspan="6" class="center">합계 (${rows.length}건)</td><td class="num">${fmt(paymentTotal(rows))}</td></tr></tbody></table>
 <h2>부서별 합계</h2><table class="summary"><thead><tr><th>부서</th><th>건수</th><th>금액(원)</th></tr></thead><tbody>${[...groups].map(([dept,g])=>`<tr><td>${esc(dept)}</td><td class="num">${g.count}</td><td class="num">${fmt(g.amount)}</td></tr>`).join('')}<tr class="sum"><td>합계</td><td class="num">${rows.length}</td><td class="num">${fmt(paymentTotal(rows))}</td></tr></tbody></table><p class="foot">${pending?'※ 지급 요청용입니다. 대표이사 승인 완료 및 미지급/예정 상태를 출력 직전 재확인했습니다. 이미 지급한 금액은 경영실 지급대장과 대조 후 중복 지급을 방지하세요. 인쇄만으로 지급이 완료되지는 않습니다.':'※ 지급 상태는 시스템에 저장된 값이며 실제 지급증빙은 경영실 지급대장과 대조하세요.'}</p>${pending?receiptMarkup(rows,{scope,date}):''}</main></body></html>`;
}
