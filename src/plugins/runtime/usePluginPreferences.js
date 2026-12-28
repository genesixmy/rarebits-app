import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { supabase } from '@/lib/customSupabaseClient';
import { getPluginAccessState } from './pluginRuntime';

// An account preference may narrow internal navigation, never grant permissions.
// Separate metadata fields keep changes to different plugins independent.
const field = slug => 'rarebit_plugin_' + slug;
export const canConfigure = slug => {
  const { plugin, canAccess } = getPluginAccessState(slug);
  return canAccess && !plugin.featureFlags?.hidden;
};

export function usePluginPreferences(enabled = true) {
  const { user } = useAuth();
  const client = useQueryClient();
  const queryKey = ['plugin-preferences', user?.id];
  const { data, isError, refetch } = useQuery({
    queryKey,
    enabled: enabled && !!user?.id,
    staleTime: 60_000,
    refetchOnWindowFocus: 'always',
    queryFn: async () => {
      const result = await supabase.auth.getUser();
      if (result.error || result.data.user?.id !== user.id) throw new Error('Account unavailable');
      return result.data.user.user_metadata ?? {};
    },
  });

  const ready = !!data && !isError;
  const canManage = slug => {
    if (!ready || !canConfigure(slug)) return false;
    const preference = data[field(slug)];
    return getPluginAccessState(slug).plugin.featureFlags?.defaultOff
      ? preference === true
      : preference !== false;
  };
  const save = async (slug, active) => {
    if (!ready || !canConfigure(slug)) throw new Error('Plugin unavailable');
    const key = field(slug);
    await client.cancelQueries({ queryKey });
    const { data: session } = await supabase.auth.getSession();
    if (session.session?.user?.id !== user.id) throw new Error('Account changed');
    const result = await supabase.auth.updateUser({ data: { [key]: active } });
    const saved = result.data?.user;
    if (result.error || saved?.id !== user.id || saved.user_metadata?.[key] !== active) {
      throw new Error('Preference not confirmed');
    }
    await client.cancelQueries({ queryKey });
    client.setQueryData(queryKey, saved.user_metadata);
  };
  return { canManage, ready, isError, refetch, save };
}
