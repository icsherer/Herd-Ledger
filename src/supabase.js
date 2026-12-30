import { createClient } from '@supabase/supabase-js'
import { capturePasswordRecoveryFromUrl, markPasswordRecovery } from './lib/passwordReset.js'

// Capture the recovery hash before createClient() consumes it and signs the user in.
capturePasswordRecoveryFromUrl()

const SUPABASE_URL = 'https://ugjtrdnqrlanrenhsddf.supabase.co'
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVnanRyZG5xcmxhbnJlbmhzZGRmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzE3ODEzMzksImV4cCI6MjA4NzM1NzMzOX0.68rqV5wW0SQLHCIBslx_l-iflhO_qWKBBEqLLY-aTUk'

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY)

supabase.auth.onAuthStateChange((event) => {
  if (event === 'PASSWORD_RECOVERY') markPasswordRecovery()
})