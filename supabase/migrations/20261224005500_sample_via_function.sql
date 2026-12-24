-- 샘플 레포트: 조회는 sample-data 함수(서비스 롤, 비밀값 SAMPLE_TOKEN)만 한다.
-- 공개 키(anon)로는 샘플 원고 함수를 직접 부르지 못하게 하고, 서비스 롤에 명시적으로 권한을 준다.
revoke execute on function public.sample_review(text) from anon, authenticated, public;
grant execute on function public.sample_review(text) to service_role;
grant execute on function public.sample_token_client(text) to service_role;
grant execute on function public.sample_review_file(text, uuid) to service_role;
