/**
 * Minimal manifest validator — fail-closed, no security theater.
 * Only validates required schema fields; trusts the runtime sandbox.
 */

export class CompositionValidator {
  constructor() {
    this.schema = {
      version: { type: 'string', required: true, pattern: /^\d+\.\d+\.\d+$/ },
      name: { type: 'string', required: true, minLength: 1, maxLength: 100 },
      entry: { type: 'string', required: true },
      components: { type: 'array', required: true, minItems: 1 },
    };
  }

  validate(manifest) {
    const errors = [];

    try {
      if (!manifest || typeof manifest !== 'object') {
        errors.push('Manifest must be an object');
        return { valid: false, errors };
      }

      for (const [field, rules] of Object.entries(this.schema)) {
        const value = manifest[field];

        if (rules.required && (value === undefined || value === null)) {
          errors.push(`Required field missing: ${field}`);
          continue;
        }
        if (value === undefined || value === null) continue;

        if (rules.type && !this.checkType(value, rules.type)) {
          errors.push(`Field "${field}" must be of type ${rules.type}`);
          continue;
        }

        if (rules.type === 'string') {
          if (rules.minLength && value.length < rules.minLength) {
            errors.push(`Field "${field}" must be at least ${rules.minLength} characters`);
          }
          if (rules.maxLength && value.length > rules.maxLength) {
            errors.push(`Field "${field}" must not exceed ${rules.maxLength} characters`);
          }
          if (rules.pattern && !rules.pattern.test(value)) {
            errors.push(`Field "${field}" format invalid (expected ${rules.pattern})`);
          }
        }

        if (rules.type === 'array') {
          if (rules.minItems && value.length < rules.minItems) {
            errors.push(`Field "${field}" must have at least ${rules.minItems} items`);
          }
        }
      }

      if (manifest.entry && manifest.components) {
        const entryExists = manifest.components.some(c => c.id === manifest.entry);
        if (!entryExists) {
          errors.push(`Entry component "${manifest.entry}" not found in components`);
        }
      }

    } catch (error) {
      errors.push(`Validation error: ${error.message}`);
    }

    return { valid: errors.length === 0, errors };
  }

  checkType(value, expectedType) {
    switch (expectedType) {
      case 'string': return typeof value === 'string';
      case 'number': return typeof value === 'number' && !isNaN(value);
      case 'boolean': return typeof value === 'boolean';
      case 'array': return Array.isArray(value);
      case 'object': return typeof value === 'object' && value !== null && !Array.isArray(value);
      default: return false;
    }
  }
}

export const validator = new CompositionValidator();

export function validateComposition(manifest) {
  return validator.validate(manifest).valid;
}

// U-3 fixed primitive set (narad #30). Anything outside this set fails closed.
export const PRIMITIVES = Object.freeze(['panel', 'chart', 'terminal', 'iframe']);

export function validateComposition(manifest) {
  const v = new CompositionValidator();
  const base = v.validate(manifest);
  const errors = [...(base.errors || [])];
  const comps = manifest?.components || [];
  for (const c of comps) {
    if (!PRIMITIVES.includes(c.type)) errors.push(`unknown primitive: ${String(c.type)}`);
  }
  return { valid: errors.length === 0, errors };
}
