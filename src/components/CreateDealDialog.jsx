import { useState, useEffect, useRef } from 'react'
import { Briefcase, Loader2 } from 'lucide-react'
import { Button } from './ui/button'
import { PanelHeader } from './ui/panel-header'
import { PipelineDropdown } from './PipelineDropdown'
import { Dialog, DialogContent, DialogHeader, DialogDescription } from './ui/dialog'
import { LeadPickerField } from './pickers/LeadPickerField'
import { displayLeadName } from '@/utils/leads'

export function CreateDealDialog({
  open,
  onOpenChange,
  leads = [],
  pipelines = [],
  prefill = null,
  onSubmit,
  saving = false,
  nestedOverlay = true,
  templatesAvailable = false,
  onUseTemplate,
  teams = [],
  currentUser = null,
}) {
  const [selectedLeadId, setSelectedLeadId] = useState(null)
  const [pipelineId, setPipelineId] = useState('')

  const apiMode = pipelines.length > 0
  const showPipelinePicker = pipelines.length > 1
  const selectedLead = selectedLeadId ? leads.find((l) => l.id === selectedLeadId) : null
  const leadLocked = !!(prefill?.leadId && leads.some((l) => l.id === prefill.leadId))

  const initializedRef = useRef(false)

  useEffect(() => {
    if (!open) {
      initializedRef.current = false
      return
    }
    if (initializedRef.current) return
    initializedRef.current = true

    const hasPrefillLead = !!(prefill?.leadId && leads.some((l) => l.id === prefill.leadId))
    const teamPipe =
      pipelines.find((p) => p.isTeamPipe) ||
      pipelines.find((p) => p.id === prefill?.teamPipelineId)
    const initialPipeline =
      prefill?.pipelineId && pipelines.some((p) => p.id === prefill.pipelineId)
        ? prefill.pipelineId
        : teamPipe?.id || pipelines[0]?.id || ''
    setSelectedLeadId(hasPrefillLead ? prefill.leadId : null)
    setPipelineId(initialPipeline)
  }, [open, prefill, leads, pipelines])

  const handleSubmit = (e) => {
    e?.preventDefault?.()
    if (!selectedLeadId) return
    if (apiMode && !pipelineId) return
    onSubmit?.({
      title: '',
      notes: '',
      leadId: selectedLeadId,
      pipelineId: apiMode ? pipelineId : null,
      payments: prefill?.payments || [],
      costs: prefill?.costs || [],
      tasks: prefill?.tasks || [],
      customFields: prefill?.customFields || {},
      pendingFiles: [],
    })
  }

  const canSubmit = !!selectedLeadId && (!apiMode || !!pipelineId)

  return (
    <Dialog
      open={open}
      modal={false}
      onOpenChange={(v) => {
        onOpenChange(v)
      }}
    >
      <DialogContent
        className="map-panel list-panel create-deal-panel fullscreen-panel flex flex-col min-h-0 p-0"
        showCloseButton={false}
        nestedOverlay={nestedOverlay}
        topLayer
      >
        <DialogHeader
          className="px-5 pt-5 pb-3 border-b border-white/20 flex-shrink-0 !text-left items-start w-full space-y-0"
          style={{ paddingTop: 'calc(1.25rem + env(safe-area-inset-top, 0px))' }}
        >
          <PanelHeader
            onBack={() => onOpenChange(false)}
            title="Create Deal"
            icon={Briefcase}
            subtitle={
              showPipelinePicker
                ? 'Link a lead and choose a pipe. Title is set from the lead automatically.'
                : 'Link a lead. Title is set from the lead automatically.'
            }
            subtitleClassName="text-sm opacity-60 whitespace-normal"
            titleClassName="text-left justify-start"
            toolbarClassName="w-full"
          />
          <DialogDescription className="sr-only">
            Create a deal from a lead.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col flex-1 min-h-0 px-5 py-4"
          style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide space-y-4 create-list-form">
            {leadLocked && selectedLead ? (
              <div>
                <label className="text-xs font-medium block mb-1 opacity-90">Lead</label>
                <div className="rounded-lg px-3 py-2.5 bg-white/5 border border-white/15 text-sm">
                  {displayLeadName(selectedLead)}
                </div>
              </div>
            ) : (
              <LeadPickerField
                label="Lead"
                required
                leads={leads}
                value={selectedLeadId}
                onChange={(lead) => setSelectedLeadId(lead?.id || null)}
              />
            )}

            {apiMode && showPipelinePicker && (
              <div>
                <label className="text-xs font-medium block mb-1 opacity-90">
                  Pipeline{' '}
                  <span className="text-red-400" aria-label="required">*</span>
                </label>
                <PipelineDropdown
                  showLabel={false}
                  value={pipelineId}
                  onChange={setPipelineId}
                  pipelines={pipelines}
                  teams={teams}
                  currentUser={currentUser}
                  placeholder="Select a pipeline…"
                />
              </div>
            )}

            {templatesAvailable && onUseTemplate && (
              <button
                type="button"
                className="text-sm text-blue-300 hover:text-blue-200 underline-offset-2 hover:underline text-left"
                onClick={() => onUseTemplate?.({ leadId: selectedLeadId, pipelineId })}
                disabled={saving}
              >
                Use a template instead
              </button>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 flex-shrink-0 border-t border-white/10 mt-3">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit || saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Create Deal'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default CreateDealDialog
