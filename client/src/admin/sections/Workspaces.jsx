// Workspaces table: name, path, type (dedicated / general / excluded), description, classified.
// The plugin's own workspace is marked and read-only.

import { adminApi } from '../api.js'
import { useAdmin } from '../context.js'
import { useResource, useSaveState } from '../hooks.js'
import { SaveState, Select, Tag } from '../controls/basic.jsx'
import { AsyncBlock, Section } from '../controls/layout.jsx'
import { TextField } from '../controls/TextField.jsx'

const TYPES = ['dedicated', 'general', 'excluded']

export function Workspaces({ defaultOpen }) {
  const { t } = useAdmin()
  return (
    <Section title={t('ws.title')} description={t('ws.desc')} defaultOpen={defaultOpen}>
      <WorkspaceTable />
    </Section>
  )
}

function WorkspaceTable() {
  const { t, err, rev } = useAdmin()
  const resource = useResource(adminApi.workspaces, { rev })
  return (
    <AsyncBlock
      resource={resource}
      t={t}
      errorText={err}
      isEmpty={data => !data?.workspaces?.length}
      empty={t('ws.empty')}
    >
      {data => (
        <div className="tda-table-wrap">
          <table className="tda-table">
            <thead>
              <tr>
                <th scope="col">{t('ws.col.name')}</th>
                <th scope="col">{t('ws.col.type')}</th>
                <th scope="col">{t('ws.col.desc')}</th>
                <th scope="col">{t('ws.col.classified')}</th>
              </tr>
            </thead>
            <tbody>
              {data.workspaces.map(ws => <WorkspaceRow key={ws.id} ws={ws} resource={resource} />)}
            </tbody>
          </table>
        </div>
      )}
    </AsyncBlock>
  )
}

function WorkspaceRow({ ws, resource }) {
  const { t, err, actions } = useAdmin()
  const [save, run] = useSaveState()
  const update = patch => run(async () => {
    const before = resource.data
    resource.setData(d => ({ ...d, workspaces: d.workspaces.map(w => (w.id === ws.id ? { ...w, ...patch, classified: true } : w)) }))
    try {
      const next = await adminApi.putWorkspace(ws.id, patch)
      if (next && next.id) resource.setData(d => ({ ...d, workspaces: d.workspaces.map(w => (w.id === ws.id ? { ...w, ...next } : w)) }))
      actions.refreshDock()
    } catch (error) {
      resource.setData(before)
      throw error
    }
  })
  const name = ws.title || ws.path || ws.id
  return (
    <tr data-internal={ws.internal ? 'true' : undefined}>
      <td className="tda-cell-name">
        <span className="tda-strong">{name}</span>
        {ws.path ? <span className="tda-mono tda-muted tda-small tda-break">{ws.path}</span> : null}
        {ws.internal ? <Tag tone="info" title={t('ws.internalHint')}>{t('ws.internal')}</Tag> : null}
        {ws.setBy === 'user' && <Tag>{t('ch.manual')}</Tag>}
      </td>
      <td>
        <Select
          value={ws.type}
          disabled={ws.internal}
          label={t('ws.typeLabel', { name })}
          options={TYPES.map(type => ({ value: type, label: t(`ws.type.${type}`) }))}
          onChange={type => update({ type })}
        />
      </td>
      <td className="tda-cell-grow">
        <TextField
          value={ws.description ?? ''}
          disabled={ws.internal}
          multiline
          rows={2}
          placeholder={t('ws.descPlaceholder')}
          label={t('ws.descLabel', { name })}
          onCommit={description => update({ description }).then((ok) => { if (!ok) throw new Error('save failed') })}
        />
        <SaveState state={save} t={t} errorText={err} />
      </td>
      <td>
        {ws.classified ? <Tag tone="success">{t('ws.classified.yes')}</Tag> : <Tag>{t('ws.classified.no')}</Tag>}
      </td>
    </tr>
  )
}
