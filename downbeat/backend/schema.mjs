// Keep MCP discovery and validation in sync. These builders cover just the
// JSON Schema subset used here. The model checks the finished project too.
import { ProjectError } from './store.mjs'

export const integer = (minimum, maximum, description) => ({ type: 'integer', minimum, maximum, description })
export const number = (minimum, maximum, description) => ({ type: 'number', minimum, maximum, description })
export const string = (maxLength, description) => ({ type: 'string', minLength: 1, maxLength, description })
export const choice = values => ({ type: 'string', enum: values })
export const bool = description => ({ type: 'boolean', description })
export const array = (items, maxItems, description) => ({ type: 'array', items, minItems: 1, maxItems, description })
export const object = (properties, required = [], minProperties = 0) => ({
  type: 'object', properties, required, minProperties, additionalProperties: false
})

export function checkInput(value, schema, path = 'arguments') {
  const fail = reason => { throw new ProjectError(400, path + ' ' + reason) }
  switch (schema.type) {
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) fail('must be an object')
      for (const key of schema.required) {
        if (!Object.hasOwn(value, key)) fail('requires ' + key)
      }
      if (Object.keys(value).length < schema.minProperties) fail('requires at least one edit')
      for (const [key, item] of Object.entries(value)) {
        if (!Object.hasOwn(schema.properties, key)) fail('has an unknown field ' + key)
        checkInput(item, schema.properties[key], path + '.' + key)
      }
      break
    }
    case 'array':
      if (!Array.isArray(value) || value.length < schema.minItems || value.length > schema.maxItems) {
        const count = schema.minItems === schema.maxItems
          ? 'exactly ' + schema.minItems
          : schema.minItems + ' to ' + schema.maxItems
        fail(`must have ${count} entries`)
      }
      value.forEach((item, i) => checkInput(item, schema.items, path + '[' + i + ']'))
      break
    case 'integer':
    case 'number':
      if (!Number.isFinite(value) || (schema.type === 'integer' && !Number.isSafeInteger(value)) ||
          value < schema.minimum || value > schema.maximum) {
        fail(`must be ${schema.type === 'integer' ? 'an integer' : 'a number'} from ${schema.minimum} to ${schema.maximum}`)
      }
      break
    case 'boolean':
      if (typeof value !== 'boolean') fail('must be a boolean')
      break
    case 'string':
      if (typeof value !== 'string') fail('must be a string')
      if (schema.enum && !schema.enum.includes(value)) fail('must be one of ' + schema.enum.join(', '))
      if (schema.maxLength && (!value.trim() || value.length > schema.maxLength)) {
        fail('must be nonblank and at most ' + schema.maxLength + ' characters')
      }
      break
    default:
      throw new Error('Missing schema rule for ' + schema.type)
  }
}
