import { useQuery } from '@tanstack/react-query'

import { DEPLOYS_KEY } from './action-button'
import { CADENCE, useCadence } from '@/lib/cadence'
import { deploysQuery } from '@/server/deploys-fn'

/**
 * `poller` is the app shell and the only one with an interval, because each
 * observer with an interval runs its own timer. `page` also re-reads on arrival.
 * `reader` uses what is there.
 */
export type DeploysRole = 'poller' | 'page' | 'reader'

export function useDeploys(role: DeploysRole = 'reader') {
  const interval = useCadence(CADENCE.deploys)
  const query = useQuery({
    queryKey: DEPLOYS_KEY,
    // Thrown, so that a failed poll keeps the last good answer on screen.
    queryFn: async () => {
      const result = await deploysQuery()
      if (result.connected && result.error) throw new Error(result.error)
      return result
    },
    refetchInterval: ({ state }) => {
      if (role !== 'poller') return false
      if (interval === false || !state.data?.deployments?.busy) return interval
      return interval === CADENCE.idle ? CADENCE.deploys : CADENCE.deploysBusy
    },
    staleTime: role === 'page' ? 0 : CADENCE.deploys,
    refetchOnMount: role !== 'reader',
    retryOnMount: role !== 'reader',
  })

  return {
    deployments: query.data?.deployments ?? null,
    disconnected: query.data?.connected === false,
    error: query.isError ? query.error.message : null,
    pending: query.isPending,
  }
}
