/** Single-proposal score rank, distinct from an employee's cumulative rank. */
import { topProposals } from '../core.js?v=2.9.15';
export function rankProposalScores(proposals = [], year = 'all') {
  const source=Array.isArray(proposals)?proposals:[];
  // The dashboard's existing positive-score and receipt-year scope, with pending reviews excluded.
  const rows=topProposals(source.filter(p=>p.review_result!=='미심사'),year,'score',Math.max(1,source.length));
  const counts=new Map();
  for(const p of rows){const score=Number(p.score);counts.set(score,(counts.get(score)||0)+1);}
  let previous=null,rank=0;
  return rows.map((proposal,index)=>{
    const score=Number(proposal.score);
    if(previous!==score)rank=index+1;
    previous=score;
    return {proposal,score,rank,tied:counts.get(score)>1,total:rows.length};
  });
}
export function proposalRankLabel(row) {
  return row?(row.tied?'공동 ':'')+row.rank+'위':'—';
}
