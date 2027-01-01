import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mainToolSpecs } from '../host/tools-main.js'
import { backgroundTool, gapTools, leadAddTool, nothingNewTool, sessionReadTools, urgentTool } from '../host/tools-channel.js'

// DSH docs/subsystems/tools.md:185–216. CI has no DSH installation, and our
// mock defineTool does not validate the author-facing parameter schema.
const scalars = {
  string: value => typeof value === 'string',
  number: Number.isFinite,
  integer: Number.isInteger,
  boolean: value => typeof value === 'boolean',
  null: value => value === null,
}

function checkProperties(properties, path) {
  assert.ok(properties && typeof properties === 'object' && !Array.isArray(properties), path)
  for (const key of Reflect.ownKeys(properties)) {
    assert.equal(typeof key, 'string', path)
    checkValue(properties[key], `${path}.${key}`, true)
  }
}

function checkValue(node, path, property = false) {
  assert.ok(node && typeof node === 'object' && !Array.isArray(node), path)
  if (Object.hasOwn(node, 'required')) {
    assert.ok(property, `${path}.required 只能用于属性`)
    assert.equal(node.required, true, `${path}.required 必须省略或为 true`)
  }
  const { type } = node
  if (Object.hasOwn(node, 'oneOf')) {
    assert.ok(!Object.hasOwn(node, 'type') && Array.isArray(node.oneOf), `${path}.oneOf`)
    node.oneOf.forEach((branch, i) => checkValue(branch, `${path}.oneOf[${i}]`))
  } else if (type === 'object') {
    assert.equal(typeof node.additionalProperties, 'boolean', `${path}.additionalProperties`)
    if (Object.hasOwn(node, 'properties')) checkProperties(node.properties, `${path}.properties`)
  } else if (type === 'array') {
    if (Object.hasOwn(node, 'items')) checkValue(node.items, `${path}.items`)
  } else {
    assert.ok(typeof type === 'string' && (type === 'json' || Object.hasOwn(scalars, type)), `${path}.type: ${type}`)
  }
  const matches = value => Object.hasOwn(scalars, type) && scalars[type](value)
  if (Object.hasOwn(node, 'enum')) assert.ok(Array.isArray(node.enum) && node.enum.every(matches), `${path}.enum 与 ${type} 不符`)
  if (Object.hasOwn(node, 'const')) assert.ok(matches(node.const), `${path}.const 与 ${type} 不符`)
}

test('主对话与渠道交给 defineTool 的参数符合 DSH 声明规则', () => {
  // Only inspect definitions; no tool body or host service runs here.
  const specs = [...mainToolSpecs({}), nothingNewTool({}), urgentTool({}), backgroundTool({}), leadAddTool({}), ...sessionReadTools({}), ...gapTools()]
  for (const { name, parameters } of specs) checkProperties(parameters, `${name}.parameters`)
})
