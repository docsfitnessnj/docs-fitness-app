import { useCallback, useEffect, useState } from 'react';
import { isBackendUnavailableError, supabase } from './supabaseClient';

export type AnnouncementAudience = 'everyone' | 'in_person' | 'online';

export type AnnouncementRow = {
  id: string;
  title: string;
  message: string;
  audience: AnnouncementAudience;
  urgent: boolean;
  createdAt: string;
  recipientCount: number;
  deviceReach: number;
};

type RawRow = {
  id: string;
  title: string;
  message: string;
  audience: string;
  urgent: boolean;
  created_at: string;
  recipient_count: number;
  device_reach: number;
};

function mapRow(r: RawRow): AnnouncementRow {
  return {
    id: r.id,
    title: r.title,
    message: r.message,
    audience: r.audience as AnnouncementAudience,
    urgent: r.urgent,
    createdAt: r.created_at,
    recipientCount: r.recipient_count,
    deviceReach: r.device_reach,
  };
}

// Doc's own ANNOUNCEMENTS tool, item 5. History reads the real
// `announcements` table directly -- any signed-in member can select it
// (migration_054's own "any signed-in member reads announcements"
// policy, since this is also the Community banner's exact data source),
// so this is a plain client select, never an RPC. The two real writes --
// the live audience count for the confirm step, and the actual send --
// are both admin-gated RPCs that raise a real error for anyone else.
export function useAnnouncements(active: boolean) {
  const [rows, setRows] = useState<AnnouncementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const { data, error: selectError } = await supabase
      .from('announcements')
      .select('id, title, message, audience, urgent, created_at, recipient_count, device_reach')
      .order('created_at', { ascending: false })
      .limit(50);
    if (selectError) {
      setError(isBackendUnavailableError(selectError) ? "Can't load announcements right now." : selectError.message);
      return;
    }
    setError(null);
    setRows(((data ?? []) as RawRow[]).map(mapRow));
  }, []);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    setLoading(true);
    refetch().finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [active, refetch]);

  const countAudience = useCallback(async (audience: AnnouncementAudience): Promise<{ count: number | null; error: string | null }> => {
    const { data, error: rpcError } = await supabase.rpc('admin_count_announcement_audience', { p_audience: audience });
    if (rpcError) {
      return {
        count: null,
        error: isBackendUnavailableError(rpcError) ? "Can't reach the backend right now." : rpcError.message,
      };
    }
    return { count: typeof data === 'number' ? data : null, error: null };
  }, []);

  const sendAnnouncement = useCallback(
    async (title: string, message: string, audience: AnnouncementAudience, urgent: boolean): Promise<{ error: string | null }> => {
      const { error: rpcError } = await supabase.rpc('admin_create_announcement', {
        p_title: title,
        p_message: message,
        p_audience: audience,
        p_urgent: urgent,
      });
      if (rpcError) {
        return { error: isBackendUnavailableError(rpcError) ? "Can't reach the backend right now." : rpcError.message };
      }
      await refetch();
      return { error: null };
    },
    [refetch]
  );

  return { rows, loading, error, refetch, countAudience, sendAnnouncement };
}
