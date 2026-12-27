import { Box } from '@mui/material'
import { TYPE_SCALE } from '../ui'
import { pillSx } from './ui'

/** A read that failed, said as one: "no stories" and "could not ask" are different answers. */
export function LoadFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <Box role="alert" sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, fontSize: TYPE_SCALE.body, color: 'text.secondary' }}>
      {what} did not load.
      <Box component="button" type="button" onClick={onRetry} sx={pillSx()}>Try again</Box>
    </Box>
  )
}
