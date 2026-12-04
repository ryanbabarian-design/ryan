-- V2.9.22: one transaction for a review and its confirmed committee.
-- Existing evaluation functions and authorization remain unchanged.
CREATE OR REPLACE FUNCTION review_committee_private_v2913.recent_for_admin(p_exclude uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE roster jsonb;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION '시스템 관리자 전용입니다.' USING ERRCODE='42501'; END IF;
 SELECT a.members INTO roster FROM review_committee_private_v2913.assignments a
 WHERE a.recorded_by=auth.uid() AND a.proposal_id IS DISTINCT FROM p_exclude
 ORDER BY a.updated_at DESC, a.proposal_id DESC LIMIT 1;
 RETURN coalesce(roster,'[]'::jsonb);
END; $$;
REVOKE ALL ON FUNCTION review_committee_private_v2913.recent_for_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION review_committee_private_v2913.recent_for_admin(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.v2922_committee_options(p_proposal_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
 SELECT public.v2913_get_review_committee(p_proposal_id) ||
 jsonb_build_object('recent_members',review_committee_private_v2913.recent_for_admin(p_proposal_id));
$$;
REVOKE ALL ON FUNCTION public.v2922_committee_options(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.v2922_committee_options(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.v2922_save_review_with_committee(
 p_proposal_id uuid,p_kind text,p_review_input jsonb,p_member_ids uuid[],
 p_expected_revision integer,p_expected_review_token text
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE before_info jsonb; after_info jsonb; review_result jsonb; saved_committee jsonb; evidence text;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_admin() THEN RAISE EXCEPTION '시스템 관리자 전용입니다.' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_review_input) IS DISTINCT FROM 'object' OR coalesce(cardinality(p_member_ids),0) NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION '심사 입력 및 심사위원 명단을 확인하세요.'; END IF;
 before_info:=public.v2913_get_review_committee(p_proposal_id);
 IF (before_info->>'revision')::integer IS DISTINCT FROM p_expected_revision OR before_info->>'current_review_token' IS DISTINCT FROM p_expected_review_token THEN
   RAISE EXCEPTION '심사결과 또는 위원 명단이 변경되었습니다. 다시 조회하세요.' USING ERRCODE='40001';
 END IF;
 IF p_kind='third' THEN
  review_result:=public.v291_save_third_review(p_proposal_id,p_review_input->'evaluation',p_review_input->'patch',(p_review_input->>'expected_updated_at')::timestamptz,p_review_input->>'reason',p_review_input->>'mode');
  evidence:=left('3차 심사 저장 시 관리자가 실제 심사위원을 확인함 · '||coalesce(p_review_input->>'reason',''),1000);
 ELSIF p_kind='legacy' THEN
  review_result:=public.v295_save_legacy_score(p_proposal_id,(p_review_input->>'score')::integer,p_review_input->>'result',p_review_input->>'basis',p_review_input->>'reason',(p_review_input->>'expected_updated_at')::timestamptz);
  evidence:=left('기존 심사자료에 근거하여 관리자가 실제 심사위원을 확인함 · '||coalesce(p_review_input->>'basis',''),1000);
 ELSE RAISE EXCEPTION '심사 종류를 확인하세요.';
 END IF;
 after_info:=public.v2913_get_review_committee(p_proposal_id);
 IF (after_info->>'revision')::integer IS DISTINCT FROM p_expected_revision THEN RAISE EXCEPTION '위원 명단이 변경되었습니다. 다시 조회하세요.' USING ERRCODE='40001'; END IF;
 saved_committee:=public.v2913_set_review_committee(p_proposal_id,p_member_ids,evidence,p_expected_revision,after_info->>'current_review_token',true);
 IF saved_committee->>'state' IS DISTINCT FROM 'confirmed' OR (saved_committee->>'revision')::integer IS DISTINCT FROM p_expected_revision+1 THEN
   RAISE EXCEPTION '심사위원 저장 결과를 확인하지 못했습니다. 심사 저장을 취소합니다.';
 END IF;
 RETURN review_result||jsonb_build_object('committee',saved_committee);
END; $$;
REVOKE ALL ON FUNCTION public.v2922_save_review_with_committee(uuid,text,jsonb,uuid[],integer,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.v2922_save_review_with_committee(uuid,text,jsonb,uuid[],integer,text) TO authenticated;
NOTIFY pgrst, 'reload schema';
