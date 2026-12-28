import { useChms } from '../api'
import { can } from '../core'
import { useAccessRefresh } from '../useAccessRefresh'

// Refresh the existing projection in place. Keep local edits while the
// user remains authorized. Defer reads during a command.
export function useMinistryAccess(surface:'ministries'|'communications') {
  const {context} = useChms()
  const watch = context.role === 'ministry_leader' || surface === 'ministries' && !can(context,'ministries.manage')
  useAccessRefresh('ministry',watch)
}
