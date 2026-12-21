-- A library of realistic size (about 1,000 cards in 14 topics) with rows in every table that is
-- backed up. Local tests only; run on a copy of heuresis_showcase after 05_personal_os.sql.
\set uid '''11111111-1111-4111-8111-111111111111'''
\set ON_ERROR_STOP on
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', false);
insert into heuresis_card_types(id,user_id,name,description,field_schema) values
 ('d0000000-0000-4000-8000-000000000001',:uid,'Vocabulary — own fields','Custom structure','[{"key":"term","role":"term","label":"Deutsch","script":"latn","required":true},{"key":"meaning","role":"meaning","label":"English","script":"latn","required":true},{"key":"register","role":"extra","label":"Register","script":"latn"}]');
insert into heuresis_study_templates(id,user_id,card_type_id,name,front,back,details,sort_order) values
 ('d1000000-0000-4000-8000-000000000001',:uid,'d0000000-0000-4000-8000-000000000001','Deutsch → English','["term"]','["meaning"]','["register"]',0);
insert into heuresis_packs(id,user_id,collection_id,card_type_id,default_template_id,title,description,theme_overrides,sort_order,archived_at)
 select ('a1000000-0000-4000-8000-0000000000'||lpad(g::text,2,'0'))::uuid,:uid,
  case when g%2=0 then 'c0000000-0000-4000-8000-000000000001' else 'c0000000-0000-4000-8000-000000000002' end::uuid,
  case when g=1 then 'd0000000-0000-4000-8000-000000000001' when g%2=0 then '00000000-0000-4000-8000-000000000001' else '00000000-0000-4000-8000-000000000003' end::uuid,
  case when g=1 then 'd1000000-0000-4000-8000-000000000001' end::uuid,
  'Topic '||g||case when g%2=0 then ' — 日常生活' else ' — Alltag & Büro' end, case when g%3=0 then E'Two lines\nand “quotes”' end,
  case when g=2 then '{"accent":"sage"}'::jsonb end, g+5, case when g=11 then now()-interval '20 days' end
 from generate_series(1,11) g;
insert into heuresis_tags(id,user_id,name,is_badge,shortcut,sort_order,color) values
 ('e1000000-0000-4000-8000-000000000001',:uid,'Lesson 7',false,null,0,null),('e1000000-0000-4000-8000-000000000002',:uid,'Spoken',true,'sp',1,'#7a2030'),('e1000000-0000-4000-8000-000000000003',:uid,'Büro',false,null,2,null);
insert into heuresis_cards(id,user_id,pack_id,data,note,favourite,interest_rank,retention,created_at,updated_at)
 select ('b0000000-0000-4000-8000-'||lpad((g*1000+n)::text,12,'0'))::uuid,:uid,('a1000000-0000-4000-8000-0000000000'||lpad(g::text,2,'0'))::uuid,
  jsonb_strip_nulls(jsonb_build_object('term',case when g%2=0 then '词'||n else 'das Wort '||n end,'reading',case when g%2=0 then 'cí '||n end,'meaning','word number '||n||' — “ünïcode” \ / '' 😀',
   '_sorted_at',case when n%2=0 then to_jsonb(now()-interval '30 days') end,'_discarded_at',case when n=87 then to_jsonb(now()-interval '3 days') end,
   '_accepted_answers',case when n=5 then '["one","two"]'::jsonb end,
   '_workspace_blocks',case when n=3 then jsonb_build_array('{"id":"w'||g||'","type":"image","dim":"examples","path":"11111111-1111-4111-8111-111111111111/card-'||g||'.png","caption":"Bild"}') end)),
  case when n%10=0 then E'A note\nwith two lines' end, n%9=0, case when n%4=0 then (n%5)+1 end, case when n%20=0 then 'reference' else 'learning' end, now()-interval '60 days'+(n||' minutes')::interval, now()-interval '9 days'
 from generate_series(1,11) g, generate_series(1,87) n;
insert into heuresis_cards(id,user_id,pack_id,data,role) values ('b9000000-0000-4000-8000-000000000001',:uid,'a1000000-0000-4000-8000-000000000002','{"term":"生词","reading":"shēngcí","meaning":"new word"}','related');
insert into heuresis_card_tags(card_id,tag_id,user_id) select id,('e1000000-0000-4000-8000-00000000000'||(1+(row_number() over (order by id))%3))::uuid,:uid from heuresis_cards where id::text like 'b0%' and (data->>'meaning') ~ '[05] —';
insert into heuresis_card_relations(user_id,source_card_id,target_card_id,relation_type,note) values
 (:uid,'b0000000-0000-4000-8000-000000002001','b9000000-0000-4000-8000-000000000001','synonym','close'),
 (:uid,'b0000000-0000-4000-8000-000000001001','b0000000-0000-4000-8000-000000001002','contrasts_with',null);
insert into heuresis_sessions(id,user_id,pack_id,mode,started_at,ended_at) select ('f0000000-0000-4000-8000-'||lpad((g*100+d)::text,12,'0'))::uuid,:uid,('a1000000-0000-4000-8000-0000000000'||lpad(g::text,2,'0'))::uuid,case when d%5=0 then 'sort' else 'flashcards' end,now()-(d||' days')::interval,now()-(d||' days')::interval+interval '12 minutes' from generate_series(1,10) g, generate_series(1,20) d;
insert into heuresis_card_events(client_event_id,user_id,card_id,pack_id,session_id,template_id,event_type,created_at)
 select gen_random_uuid(),:uid,('b0000000-0000-4000-8000-'||lpad((g*1000+n)::text,12,'0'))::uuid,('a1000000-0000-4000-8000-0000000000'||lpad(g::text,2,'0'))::uuid,
  ('f0000000-0000-4000-8000-'||lpad((g*100+1+n%20)::text,12,'0'))::uuid, case when g=1 then 'd1000000-0000-4000-8000-000000000001' end::uuid, kind, now()-((1+n%20)||' days')::interval+(n||' seconds')::interval
 from generate_series(1,10) g, generate_series(1,55) n, unnest(array['encountered','revealed',case when n%6=0 then 'again' when n%5=0 then 'hard' when n%11=0 then 'easy' else 'good' end]) kind;
insert into heuresis_card_events(client_event_id,user_id,card_id,pack_id,session_id,event_type,created_at) select gen_random_uuid(),:uid,('b0000000-0000-4000-8000-'||lpad((2000+n)::text,12,'0'))::uuid,'a1000000-0000-4000-8000-000000000002','f0000000-0000-4000-8000-000000000201','again',now()-interval '1 hour' from generate_series(6,18,6) n;
update heuresis_review_mistakes set resolved_at=now() where id=(select id from heuresis_review_mistakes order by id limit 1);
insert into heuresis_review_corrections(user_id,card_id,pack_id,session_id,grade,attempt,reference_answer,explanation) values (:uid,'b0000000-0000-4000-8000-000000002006','a1000000-0000-4000-8000-000000000002','f0000000-0000-4000-8000-000000000201','again','词五','词6','Confused two words');
insert into heuresis_learn_rounds(id,user_id,card_id,pack_id,cycle,round_number,plan,status,score,correct_count,recall_correct,ready,started_at,completed_at)
 select ('f2000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,:uid,('b0000000-0000-4000-8000-'||lpad((3000+n)::text,12,'0'))::uuid,'a1000000-0000-4000-8000-000000000003',0,1,'[1,2,3,4,5]',case when n%4=0 then 'active' else 'completed' end,30,4,true,false,now()-interval '2 days',case when n%4<>0 then now()-interval '2 days' end from generate_series(1,40) n;
insert into heuresis_learn_attempts(round_id,position,user_id,card_id,pack_id,stage,exercise_type,correct,assisted,points,response,expected,created_at)
 select ('f2000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,p,:uid,('b0000000-0000-4000-8000-'||lpad((3000+n)::text,12,'0'))::uuid,'a1000000-0000-4000-8000-000000000003',(array['recognition','reconstruction','completion','context','recall'])[p],'type-'||p,p<>2,false,case when p=2 then -10 else 10 end,'Antwort '||n,'das Wort '||n,now()-interval '2 days' from generate_series(1,40) n, generate_series(1,5) p where n%4<>0 or p<3;
insert into heuresis_catalogues(user_id,title,criteria) values (:uid,'Often missed','{"collectionId":"all","packId":"all","tagIds":[],"status":"again","query":""}');
insert into heuresis_highlight_rules(user_id,lang,text,style,color,whole_word,card_id) values (:uid,'de','sich','color','#7a2030',true,null),(:uid,'zh','词','mark',null,false,'b0000000-0000-4000-8000-000000002001');
insert into heuresis_reading_author_profiles(user_id,name,description,aliases,portrait_path) values (:uid,'Franz Kafka','Prague',array['F. Kafka','Kafka, "Franz"'],'11111111-1111-4111-8111-111111111111/kafka.jpg');
insert into knowledge_mistake_modes(id,user_id,name,description,symbol,sort_order) values ('e2000000-0000-4000-8000-000000000001',:uid,'Word order','Verb position','↔',0);
update knowledge_records set mistake_mode_id='e2000000-0000-4000-8000-000000000001', accent_color='amber', icon='✅' where kind='mistake';
insert into knowledge_records(user_id,topic_id,kind,title,body,category,deleted_at) values (:uid,'70b00000-0000-4000-8000-0000000000d1','note','In the Trash','still recoverable','note',now()-interval '1 day');
insert into knowledge_practice_events(user_id,record_id,outcome,answer,source) select :uid,id,'incorrect','','repeated' from knowledge_records where kind='mistake' limit 1;
insert into language_lessons(id,user_id,title) values ('e3000000-0000-4000-8000-000000000001',:uid,'Lesson'); insert into capture_sets(id,user_id,title) values ('e4000000-0000-4000-8000-000000000001',:uid,'Set');
insert into knowledge_entries(user_id,entry_type,front,back,subject,source_type,source_id,lesson_id,capture_set_id,ai_suggestion) values
 (:uid,'pair','刚才','just now','Chinese','language','zh','e3000000-0000-4000-8000-000000000001','e4000000-0000-4000-8000-000000000001','{"a":[1,2.5,null]}'),(:uid,'note','Ask about 了',null,null,null,null,null,null,null);
insert into capital_reading_items(id,user_id,title,author,status,importance,notes,start_date,finish_date) values
 ('e5000000-0000-4000-8000-000000000001',:uid,'Die Verwandlung','Franz Kafka','Read',1,E'Notes\nline 2','2026-01-03','2026-02-01'),('e5000000-0000-4000-8000-000000000002',:uid,'Middlemarch','George Eliot','Reading',2,null,'2026-11-01',null),('e5000000-0000-4000-8000-000000000003',:uid,'Faust','Goethe','To read',3,null,null,null);
insert into capital_reading_quotes(user_id,reading_id,text,attribution,page) select :uid,'e5000000-0000-4000-8000-000000000001','A test passage, number '||g,'Franz Kafka',g::text from generate_series(1,12) g;
insert into page_backgrounds(user_id,page_key,storage_path) values (:uid,'heuresis','11111111-1111-4111-8111-111111111111/wall.webp'),(:uid,'heuresis-study','11111111-1111-4111-8111-111111111111/study/wall.png');
insert into catalogue_subjects(id,user_id,name,description,illustration) values ('e6000000-0000-4000-8000-000000000001',:uid,'Didactica','Lessons','{"path":"11111111-1111-4111-8111-111111111111/subject.png","mime":"image/png"}'),('e6000000-0000-4000-8000-000000000002',:uid,'History','',null);
insert into catalogue_folders(id,user_id,subject_id,name,symbol) values ('e7000000-0000-4000-8000-000000000001',:uid,'e6000000-0000-4000-8000-000000000001','German','🇩🇪');
insert into catalogue_volumes(id,user_id,subject_id,title,edition,edition_date) values ('e8000000-0000-4000-8000-000000000001',:uid,'e6000000-0000-4000-8000-000000000001','Volume I','I','2026-12-01');
insert into catalogue_articles(id,user_id,title,subject_id,folder_id,volume_id,status,published_at,pages) values
 ('e9000000-0000-4000-8000-000000000001',:uid,'Wohnen in der Großstadt','e6000000-0000-4000-8000-000000000001','e7000000-0000-4000-8000-000000000001','e8000000-0000-4000-8000-000000000001','published',now()-interval '4 days','[{"id":"p1","format":2,"blocks":[{"id":"b1","type":"heading","level":1,"text":"Wohnen in der Großstadt"},{"id":"b2","type":"text","text":"Viele Menschen ziehen in die Stadt."}]}]'),
 ('e9000000-0000-4000-8000-000000000002',:uid,'Deleted draft',null,null,null,'draft',null,'[]');
update catalogue_articles set deleted_at=now()-interval '2 days' where id='e9000000-0000-4000-8000-000000000002';
insert into polysemy_collections(id,user_id,title,layout) values ('ea000000-0000-4000-8000-000000000001',:uid,'Communication','[{"lang":"de"},{"lang":"ru"},{"column":"eb000000-0000-4000-8000-000000000001"}]');
insert into polysemy_columns(id,user_id,name) values ('eb000000-0000-4000-8000-000000000001',:uid,'Register');
insert into polysemy_entries(id,user_id,words,fields,sense) select ('ec000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,:uid,jsonb_build_object('de','Wort '||n,'ru','слово '||n),jsonb_build_object('eb000000-0000-4000-8000-000000000001','formal'),'sense '||n from generate_series(1,316) n;
insert into polysemy_memberships(user_id,collection_id,entry_id,position) select :uid,'ea000000-0000-4000-8000-000000000001',('ec000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,n+0.5 from generate_series(1,316) n;
insert into heuresis_document_folders(user_id,name) values (:uid,'Lingoda'),(:uid,'Empty folder');
insert into heuresis_document_details(path,user_id,title,folder) values ('11111111-1111-4111-8111-111111111111/doc-1',:uid,'Lingoda B1.2 — Wohnen','Lingoda');
insert into heuresis_catalogue_drive_receipts(path,user_id,drive_id,backed_up_at) values ('11111111-1111-4111-8111-111111111111/doc-1',:uid,'drive-1',now()-interval '1 day');
