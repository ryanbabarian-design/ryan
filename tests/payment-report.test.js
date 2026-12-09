import test from 'node:test';
import assert from 'node:assert/strict';
import {isPayable,isPaid,paymentTotal,validatePaymentSelection,paymentPrintMarkup,paymentTableMarkup,paymentRecipients} from '../js/admin/payment-report.js';
const p=(id,extra={})=>({id,proposal_no:'Q26-'+id,received_date:'2026-12-01',title:'<검증>',proposer_name:'테스트',department:'생산',status:'심사완료',ceo_submission_status:'승인완료',payment_status:'미지급',review_result:'채택',award_amount:30000,...extra});
test('only approved positive recognized unpaid proposals are requests',()=>{
 const rows=[p('1'),p('2',{payment_status:'예정',review_result:'건수처리',award_amount:5000}),p('3',{payment_status:'완료'}),p('4',{ceo_submission_status:'상신완료'}),p('5',{award_amount:0}),p('6',{review_result:'미채택'}),p('7',{status:'심사중'}),p('8',{award_amount:'invalid'}),p('9',{is_deleted:true})];
 assert.deepEqual(rows.filter(isPayable).map(p=>p.id),['1','2']);assert.deepEqual(rows.filter(isPaid).map(p=>p.id),['3']);assert.equal(paymentTotal(rows.filter(isPayable)),35000);
});
test('print rejects stale or already paid selection and duplicate ids',()=>{
 const a=p('1');assert.deepEqual(validatePaymentSelection([a],[a],'payment'),[a]);assert.throws(()=>validatePaymentSelection([a],[{...a,payment_status:'완료'}],'payment'));assert.throws(()=>validatePaymentSelection([a],[{...a,award_amount:10000}],'payment'));assert.throws(()=>validatePaymentSelection([a,a],[a],'payment'));
});
test('print markup has total, escaped text, and separate request versus paid history',()=>{
 const a=p('1'), b=p('2',{award_amount:5000});const s=paymentPrintMarkup([a,b],{queue:'payment',scope:'2026년'});
 assert.match(s,/지급 요청서/);assert.match(s,/35,000/);assert.match(s,/&lt;검증&gt;/);assert.doesNotMatch(s,/<검증>/);assert.match(paymentTableMarkup([a,b],'payment'),/경영실 제출용 지급 요청서 인쇄/);assert.match(paymentPrintMarkup([p('3',{payment_status:'완료'})],{queue:'paid'}),/지급완료 내역서/);
});
test('recipient sheet groups the exact selected awards and preserves recorded employee identity',()=>{
 const a=p('1',{proposer_name:'직원 A',employee_id:'A',award_amount:30000});
 const b=p('2',{proposer_name:'직원 A',employee_id:'A',award_amount:5000});
 const c=p('3',{proposer_name:'직원 A',employee_id:'B',award_amount:10000});
 const d=p('4',{proposer_name:'직원 A',department:'공무',employee_id:'A',award_amount:10000});
 const rows=[a,b,c,d], roster=paymentRecipients(rows);
 assert.equal(roster.length,3);
 assert.equal(roster.reduce((n,g)=>n+g.amount,0),55000);
 assert.equal(roster.reduce((n,g)=>n+g.count,0),4);
 const g=roster.find(g=>g.department==='생산'&&g.count===2);
 assert.deepEqual(g.numbers,['Q26-1','Q26-2']);assert.equal(g.amount,35000);assert.equal(g.identityConflict,true);
 const s=paymentPrintMarkup(rows,{queue:'payment',scope:'2026년'});
 assert.match(s,/제안 포상금 수령 확인서/);
 assert.match(s,/수령일/);assert.match(s,/수령인 서명/);
 assert.match(s,/Q26-1, Q26-2/);
 assert.match(s,/class="receipt-date"><\/td><td class="receipt-signature"><\/td>/);
 assert.match(s,/break-before:page/);
 assert.doesNotMatch(paymentPrintMarkup([p('9',{payment_status:'완료'})],{queue:'paid'}),/<h1>제안 포상금 수령 확인서<\/h1>/);
});
test('unidentified same department/name rows sum, while different departments stay separate',()=>{
 const rows=[p('1',{award_amount:5000}),p('2',{award_amount:30000}),p('3',{department:'공무',award_amount:10000})];
 const roster=paymentRecipients(rows);assert.equal(roster.length,2);assert.equal(roster.find(g=>g.department==='생산').amount,35000);
});

test('print request, recipient signature and paid history show the original embedded company logo',()=>{
 const a=p('1'), s=paymentPrintMarkup([a],{queue:'payment',scope:'2026년'});
 const logos=[...s.matchAll(/<img class="brand-logo" src="data:image\/png;base64,([^"]+)"/g)];
 assert.equal(logos.length,2);
 assert.equal(logos[0][1],logos[1][1]);
 assert.equal(logos[0][1].startsWith('iVBORw0KGgo'),true);
 assert.match(s,/alt="HANA METAL 하나금속 공식 로고"/);
 const paid=paymentPrintMarkup([p('2',{payment_status:'완료'})],{queue:'paid'});
 assert.equal([...paid.matchAll(/<img class="brand-logo" /g)].length,1);
});
