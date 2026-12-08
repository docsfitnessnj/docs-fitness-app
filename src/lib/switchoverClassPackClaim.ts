import { supabase } from './supabaseClient';

// SOMBLE SWITCHOVER ROUND, task 6 -- "when a user whose email matches a
// class_pack row signs in... automatically grant the row's credits...
// server side, not requiring Doc to be signed in." The real matching,
// additive-grant, and exactly-once logic all live server side
// (switchover_claim_class_pack_for_me(), migration_053) -- this is just
// the one client-side trigger that calls it, fired from App.tsx's own
// MainApp, the exact "prefetch on sign-in" shape the group chat/Message
// Doc prefetches already established (see the comments right above this
// effect's own call site). A no-op, every time, for the overwhelming
// majority of signed-in accounts -- the function itself only ever does
// anything when a real, not-yet-done class_pack row matches this exact
// account, and running it a second (or hundredth) time for an account
// that's already claimed one is a genuine no-op too, confirmed directly
// against a real local Postgres instance in this round's own testing. A
// failure here is intentionally never surfaced to the member -- Doc can
// always finish the grant by hand from the SWITCHOVER admin screen.
export async function claimSwitchoverClassPackOnSignIn(): Promise<void> {
  const { error } = await supabase.rpc('switchover_claim_class_pack_for_me');
  if (error) {
    console.error('claimSwitchoverClassPackOnSignIn: RPC failed', error);
  }
}
