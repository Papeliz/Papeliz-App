import { Lock } from 'lucide-react'
import { PapelizPillButton } from '../ui/papeliz-buttons'
import { requestPapelizSingleFileAddToVault } from './papeliz-single-file-add-to-vault-request-store'
import { usePapelizWorkspaceStore } from './papeliz-workspace-store'

// Under the tab of a file opened on its own: it is read only, and Add to a Vault… makes it editable. In the
// app's soft blue: reading a file isn't a problem, so it isn't drawn as a warning. It stays while the file is open.
export function PapelizSingleFileReadOnlyStrip() {
  const isOpenVaultSingleFileReadOnly = usePapelizWorkspaceStore((workspaceState) => workspaceState.openVault?.papelizVaultAdapter.papelizVaultKind === 'single-file-read-only')
  if (!isOpenVaultSingleFileReadOnly) return null
  return (
    <div
      role="region"
      aria-label="Read Only"
      className="flex flex-none items-center gap-2.5 border-b border-papeliz-blue-line bg-papeliz-blue-soft px-3 py-1.5 text-[13.5px] text-papeliz-ink max-sm:flex-wrap max-sm:gap-y-1.5"
    >
      <Lock className="size-4 flex-none text-papeliz-blue" aria-hidden="true" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold text-papeliz-blue">Read only.</span> To edit this file, add it to a vault.
      </p>
      <PapelizPillButton pillButtonVariant="primary" className="h-8 flex-none px-3.5 text-[13px]" onClick={requestPapelizSingleFileAddToVault}>
        Add to a Vault…
      </PapelizPillButton>
    </div>
  )
}
