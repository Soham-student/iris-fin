# TEST ONLY environment for running the app against the local database and the stand-in services.
export NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
export NEXT_PUBLIC_SUPABASE_ANON_KEY=test-anon-key
export SUPABASE_SERVICE_ROLE_KEY=test-service-key
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/ims_app
export APP_URL=http://localhost:3000
export NEXT_TELEMETRY_DISABLED=1
export NO_PROXY=localhost,127.0.0.1
export no_proxy=localhost,127.0.0.1
