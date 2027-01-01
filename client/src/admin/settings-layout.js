import { sameModel } from './validate.js'

// The Host can stop at main-missing before checking the models. Check the loaded
// catalogue too, but don't treat a pending or failed request as an empty list.
export function settingsLayout(status, cfg, catalogue, firstUse, compatible) {
  const main = status?.main?.state
  const repairMain = !!main && main !== 'ok'
  const repairModels = firstUse || status?.problems?.some(p =>
    ['no-main-model', 'no-channel-model', 'model-unavailable'].includes(p.code)
  ) || [cfg.mainModel, cfg.channelModel].some(ref => {
    if (!ref) return true
    if (!Array.isArray(catalogue)) return false
    const entry = catalogue.find(m => sameModel(m, ref))
    return !entry || !!(compatible && ref.reasoningEffort && !entry.reasoningEfforts?.includes(ref.reasoningEffort))
  })
  const order = []
  if (repairModels) order.push('models')
  if (repairMain) order.push('main')
  order.push('pace')
  if (!repairModels) order.push('models')
  return { order, repairModels, repairMain }
}
