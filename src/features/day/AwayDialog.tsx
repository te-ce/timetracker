import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { QUERY_KEYS } from '../../shared/queryKeys'
import { AbsenceQuestion } from './AbsenceQuestion'

/** Desktop app only: the main process reports absences, see electron/away-tracker.cjs. */
export function AwayDialog() {
  const queryClient = useQueryClient()
  const { data: absence } = useQuery({
    queryKey: QUERY_KEYS.pendingAbsence,
    // The network is often still down right after a wake; the default mode would wait for it.
    networkMode: 'always',
    queryFn: () => window.electronAPI?.away.getPending() ?? Promise.resolve(null),
  })

  useEffect(
    () =>
      window.electronAPI?.away.onReturned(() => {
        // Invalidating alone would settle for a first load still in flight, which may predate the return.
        void queryClient
          .cancelQueries({ queryKey: QUERY_KEYS.pendingAbsence })
          .then(() => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.pendingAbsence }))
      }),
    [queryClient],
  )

  return absence ? <AbsenceQuestion key={absence.leftAt} absence={absence} /> : null
}
