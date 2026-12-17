import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/services/store.js';
import { resolveApprovalPermission } from '../js/core.js';
import { buildCeoRows, ceoSelection } from '../js/admin/ceo-inbox-core.js';
import { renderCeoInbox } from '../js/admin/ceo-inbox-ui.js';

const step = {id:5, role_name:'대표이사', step_order:4, active:true, auto_author:false};
const user = {id:'signed-in', email:'ceo@fixture.invalid'};
const assignment = {id:1, step_id:5, active:true, department:null, user_id:user.id};
const proposals = Array.from({length:7}, (_,i)=>({
  id:'p'+i, proposal_no:'Q26-90'+i, title:'제안 <'+i+'>', received_date:'2026-12-01',
  approval_required:false, legacy_ceo_direct:true, legacy_score_revision:1,
  legacy_score_registered_at:'2026-12-02', score:75, review_result:'채택', award_amount:30000,
  payment_status:i%2?'예정':'미지급', ceo_submission_status:'상신완료'
}));

// Return only the requested columns, as the real client does.
function fixture() {
  const client = {
    auth:{
      signInWithPassword:async()=>({data:{user}}),
      getSession:async()=>({data:{session:{user}}})
    },
    from(table) {
      const filters = {};
      return {
        select(columns){this.columns=columns.split(',');return this;},
        eq(key,value){filters[key]=value;return this;},
        async maybeSingle(){assert.equal(table,'admins');return {data:null};},
        then(resolve,reject){
          assert.equal(table,'approval_assignments');
          assert.deepEqual(filters,{user_id:user.id,active:true});
          return Promise.resolve({data:[Object.fromEntries(this.columns.map(k=>[k,assignment[k]]))]}).then(resolve,reject);
        }
      };
    }
  };
  globalThis.window={supabase:{createClient:()=>client}};
  return createStore({demoMode:false,supabaseUrl:'https://fixture.invalid',supabaseAnonKey:'fixture'});
}

for (const method of ['loginAdmin','getAdminSession']) {
  test(method+' matches the signer on every direct submission and keeps other users blocked',async()=>{
    const account=await fixture()[method](user.email,'fixture');
    for (const p of proposals) {
      const record={proposal_id:p.id, step_id:step.id, status:'대기', actionable_at:'2026-12-03', assigned_user_id:user.id};
      const can=(patch={},proposal=p)=>resolveApprovalPermission(proposal,[step],[{...record,...patch}],account.assignments).canAct;
      assert.equal(can(),true);
      for(const invalid of [{assigned_user_id:'other'},{assigned_user_id:null},{proposal_id:'other'},{step_id:3},{status:'승인'},{actionable_at:null}]) assert.equal(can(invalid),false);
      assert.equal(can({},{...p,payment_status:'완료'}),false);
      assert.equal(can({},{...p,ceo_submission_status:'미상신'}),false);
    }
  });
}

test('title opens individual review even when batch selection is unavailable',()=>{
  const inbox=proposals.map(p=>({proposal_id:p.id,role_name:'대표이사',can_act:p.id!=='p0'}));
  const rows=buildCeoRows(inbox,proposals);
  const html=renderCeoInbox(rows);
  assert.equal((html.match(/class="ceo-title">\s*<button[^>]*data-route="admin\/review\/p\d"/g)||[]).length,7);
  assert.match(html,/제안 &lt;0&gt;/);
  assert.equal((html.match(/class="ceo-approve-checkbox"/g)||[]).length,6);
  assert.throws(()=>ceoSelection(rows,['p0']));
  assert.equal(ceoSelection(rows,['p1','p2']).count,2);
});
