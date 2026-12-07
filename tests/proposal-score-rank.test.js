import test from 'node:test';
import assert from 'node:assert/strict';
import {rankProposalScores,proposalRankLabel} from '../js/reports/proposal-score-rank.js';
const p=(no,score,more={})=>({proposal_no:no,score,received_date:'2026-11-20',review_result:'채택',...more});
test('individual proposals: 74,73,72,71,71,70,70,70,68,68 share competition ranks',()=>{
 const scores=[74,73,72,71,71,70,70,70,68,68];
 const rows=rankProposalScores(scores.map((s,i)=>p('P'+i,s)),'2026');
 assert.deepEqual(rows.map(r=>r.rank),[1,2,3,4,4,6,6,6,9,9]);
 assert.equal(proposalRankLabel(rows[5]),'공동 6위');
 assert.equal(proposalRankLabel(rows[0]),'1위');
});
test('same person multiple entries are ranked separately, full year scope and pending exclusion',()=>{
 const rows=rankProposalScores([p('A',90,{proposer_name:'A'}),p('B',70,{proposer_name:'A'}),p('C',80),p('past',99,{received_date:'2025-01-01'}),p('pending',100,{review_result:'미심사'}),p('blank',null),p('zero',0)],'2026');
 assert.deepEqual(rows.map(r=>r.proposal.proposal_no),['A','C','B']);
 assert.deepEqual(rows.map(r=>r.rank),[1,2,3]);
 assert.equal(rows[2].total,3);
 assert.equal(proposalRankLabel(undefined),'—');
});
test('ties extending beyond top ten use full population',()=>{
 const rows=rankProposalScores(Array.from({length:13},(_,i)=>p(String(i),i<9?100-i:80)),'2026');
 assert.equal(rows[9].rank,10);assert.equal(rows[12].rank,10);assert.equal(rows[9].tied,true);
});
