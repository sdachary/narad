/**
 * Narad U4 Composition Protocol - Validator
 * Fail-closed validation for composition manifests
 * 
 * Design: Fail-closed means any validation error or exception
 * results in REJECT, never PASS. This prevents malicious or
 * malformed compositions from executing.
 */

export class CompositionValidator {
  constructor() {
    this.schema = {
      version: { type: 'string', required: true, pattern: /^\d+\.\d+\.\d+$/ },
      name: { type: 'string', required: true, minLength: 1, maxLength: 100 },
      description: { type: 'string', required: false, maxLength: 500 },
      author: { type: 'string', required: false, maxLength: 100 },
      license: { type: 'string', required: false, maxLength: 50 },
      entry: { type: 'string', required: true },
      components: { type: 'array', required: true, minItems: 1 },
      permissions: { type: 'object', required: false },
      dependencies: { type: 'object', required: false },
      metadata: { type: 'object', required: false },
    };

    this.allowedPermissions = [
      'network',
      'storage',
      'clipboard',
      'notifications',
      'geolocation',
      'camera',
      'microphone',
      'fullscreen',
      'payment',
    ];

    this.allowedComponentTypes = [
      'widget',
      'panel',
      'modal',
      'overlay',
      'command',
      'api',
      'hook',
    ];
  }

  /**
   * Validate a composition manifest
   * @param {Object} manifest - The composition manifest to validate
   * @returns {Object} Validation result { valid: boolean, errors: string[], warnings: string[] }
   */
  validate(manifest) {
    const errors = [];
    const warnings = [];

    try {
      // Basic type check
      if (!manifest || typeof manifest !== 'object') {
        errors.push('Manifest must be an object');
        return { valid: false, errors, warnings };
      }

      // Validate required fields
      for (const [field, rules] of Object.entries(this.schema)) {
        const value = manifest[field];
        
        if (rules.required && (value === undefined || value === null)) {
          errors.push(`Required field missing: ${field}`);
          continue;
        }

        if (value === undefined || value === null) continue;

        // Type validation
        if (rules.type && !this.checkType(value, rules.type)) {
          errors.push(`Field "${field}" must be of type ${rules.type}`);
          continue;
        }

        // String validations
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

        // Array validations
        if (rules.type === 'array') {
          if (rules.minItems && value.length < rules.minItems) {
            errors.push(`Field "${field}" must have at least ${rules.minItems} items`);
          }
          // Validate each component in the array
          if (field === 'components') {
            value.forEach((comp, idx) => {
              const compErrors = this.validateComponent(comp, idx);
              errors.push(...compErrors);
            });
          }
        }

        // Object validations
        if (rules.type === 'object') {
          if (field === 'permissions') {
            const permErrors = this.validatePermissions(value);
            errors.push(...permErrors);
          }
          if (field === 'dependencies') {
            const depErrors = this.validateDependencies(value);
            errors.push(...depErrors);
          }
        }
      }

      // Additional cross-field validations
      if (manifest.entry && manifest.components) {
        const entryExists = manifest.components.some(c => c.id === manifest.entry);
        if (!entryExists) {
          errors.push(`Entry component "${manifest.entry}" not found in components`);
        }
      }

      // Security checks
      const securityErrors = this.securityChecks(manifest);
      errors.push(...securityErrors);

      // Warnings for best practices
      if (manifest.components && manifest.components.length > 50) {
        warnings.push('Large number of components may impact performance');
      }
      if (!manifest.license) {
        warnings.push('No license specified');
      }

    } catch (error) {
      // Fail-closed: any exception during validation = REJECT
      errors.push(`Validation error: ${error.message}`);
    }

    return {
      valid: errors.length === 0,
      errors,
      warnings,
    };
  }

  /**
   * Check if value matches expected type
   */
  checkType(value, expectedType) {
    switch (expectedType) {
      case 'string':
        return typeof value === 'string';
      case 'number':
        return typeof value === 'number' && !isNaN(value);
      case 'boolean':
        return typeof value === 'boolean';
      case 'array':
        return Array.isArray(value);
      case 'object':
        return typeof value === 'object' && value !== null && !Array.isArray(value);
      default:
        return false;
    }
  }

  /**
   * Validate a single component definition
   */
  validateComponent(comp, index) {
    const errors = [];

    if (!comp || typeof comp !== 'object') {
      errors.push(`Component ${index}: must be an object`);
      return errors;
    }

    // Required fields
    if (!comp.id || typeof comp.id !== 'string') {
      errors.push(`Component ${index}: missing or invalid "id"`);
    } else if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(comp.id)) {
      errors.push(`Component ${index}: "id" must be alphanumeric with underscores/hyphens, starting with a letter`);
    }

    if (!comp.type || !this.allowedComponentTypes.includes(comp.type)) {
      errors.push(`Component ${index}: invalid or missing "type" (allowed: ${this.allowedComponentTypes.join(', ')})`);
    }

    // Optional fields with validation
    if (comp.props !== undefined) {
      if (typeof comp.props !== 'object' || comp.props === null || Array.isArray(comp.props)) {
        errors.push(`Component ${index}: "props" must be an object`);
      }
    }

    if (comp.events !== undefined) {
      if (typeof comp.events !== 'object' || comp.events === null || Array.isArray(comp.events)) {
        errors.push(`Component ${index}: "events" must be an object`);
      } else {
        for (const [eventName, handler] of Object.entries(comp.events)) {
          if (typeof handler !== 'string') {
            errors.push(`Component ${index}: event handler "${eventName}" must be a string (function name)`);
          } else if (!/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(handler)) {
            errors.push(`Component ${index}: invalid handler name "${handler}"`);
          }
        }
      }
    }

    if (comp.permissions !== undefined) {
      const permErrors = this.validatePermissions(comp.permissions, `Component ${index}`);
      errors.push(...permErrors);
    }

    return errors;
  }

  /**
   * Validate permissions object
   */
  validatePermissions(perms, context = 'Manifest') {
    const errors = [];

    if (!perms || typeof perms !== 'object' || Array.isArray(perms)) {
      errors.push(`${context}: "permissions" must be an object`);
      return errors;
    }

    for (const [perm, value] of Object.entries(perms)) {
      if (!this.allowedPermissions.includes(perm)) {
        errors.push(`${context}: unknown permission "${perm}"`);
      }
      if (typeof value !== 'boolean') {
        errors.push(`${context}: permission "${perm}" must be boolean`);
      }
    }

    return errors;
  }

  /**
   * Validate dependencies object
   */
  validateDependencies(deps, context = 'Manifest') {
    const errors = [];

    if (!deps || typeof deps !== 'object' || Array.isArray(deps)) {
      errors.push(`${context}: "dependencies" must be an object`);
      return errors;
    }

    for (const [depName, version] of Object.entries(deps)) {
      if (typeof depName !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(depName)) {
        errors.push(`${context}: invalid dependency name "${depName}"`);
      }
      if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(version)) {
        errors.push(`${context}: invalid version "${version}" for dependency "${depName}" (expected semver)`);
      }
    }

    return errors;
  }

  /**
   * Security checks - fail closed on any suspicious patterns
   */
  securityChecks(manifest) {
    const errors = [];

    // Check for dangerous patterns in component code references
    const dangerousPatterns = [
      /eval\s*\(/,
      /Function\s*\(/,
      /new\s+Function/,
      /document\.write/,
      /innerHTML\s*=/,
      /outerHTML\s*=/,
      /insertAdjacentHTML/,
      /javascript:/,
      /data:text\/html/,
      /<script/i,
      /on\w+\s*=/i,  // inline event handlers
      /__proto__/,
      /constructor\s*\[/,
      /prototype\s*\[/,
    ];

    const manifestStr = JSON.stringify(manifest);
    
    for (const pattern of dangerousPatterns) {
      if (pattern.test(manifestStr)) {
        errors.push(`Security: Dangerous pattern detected in manifest`);
        break; // One is enough to reject
      }
    }

    // Check for excessively large manifests (DoS prevention)
    if (manifestStr.length > 1024 * 1024) { // 1MB
      errors.push('Security: Manifest exceeds maximum size (1MB)');
    }

    // Check component count (DoS prevention)
    if (manifest.components && manifest.components.length > 200) {
      errors.push('Security: Too many components (max 200)');
    }

    return errors;
  }

  /**
   * Validate composition source code (for iframe sandbox)
   * @param {string} code - JavaScript code to validate
   * @returns {Object} Validation result
   */
  validateCode(code) {
    const errors = [];
    
    try {
      // Basic syntax check using Function constructor (safer than eval)
      // This validates syntax without executing
      new Function(code);
    } catch (error) {
      errors.push(`Syntax error: ${error.message}`);
    }

    // Security patterns in code
    const dangerousPatterns = [
      { pattern: /eval\s*\(/, desc: 'eval() usage' },
      { pattern: /Function\s*\(/, desc: 'Function constructor' },
      { pattern: /new\s+Function/, desc: 'new Function()' },
      { pattern: /document\.write/, desc: 'document.write' },
      { pattern: /innerHTML\s*=/, desc: 'innerHTML assignment' },
      { pattern: /outerHTML\s*=/, desc: 'outerHTML assignment' },
      { pattern: /insertAdjacentHTML/, desc: 'insertAdjacentHTML' },
      { pattern: /javascript:/, desc: 'javascript: protocol' },
      { pattern: /data:text\/html/, desc: 'data: HTML' },
      { pattern: /<script/i, desc: 'script tag' },
      { pattern: /on\w+\s*=/i, desc: 'inline event handler' },
      { pattern: /require\s*\(/, desc: 'require() usage' },
      { pattern: /import\s*\(/, desc: 'dynamic import()' },
      { pattern: /fetch\s*\(/, desc: 'fetch() usage' },
      { pattern: /XMLHttpRequest/, desc: 'XHR usage' },
      { pattern: /WebSocket/, desc: 'WebSocket usage' },
      { pattern: /localStorage/, desc: 'localStorage access' },
      { pattern: /sessionStorage/, desc: 'sessionStorage access' },
      { pattern: /indexedDB/, desc: 'IndexedDB access' },
      { pattern: /navigator\./, desc: 'navigator API access' },
      { pattern: /window\./, desc: 'window API access' },
      { pattern: /document\./, desc: 'document API access' },
      { pattern: /parent\./, desc: 'parent frame access' },
      { pattern: /top\./, desc: 'top frame access' },
      { pattern: /frames\[/, desc: 'frames array access' },
      { pattern: /postMessage/, desc: 'postMessage usage' },
      { pattern: /addEventListener/, desc: 'event listener registration' },
      { pattern: /setTimeout/, desc: 'setTimeout usage' },
      { pattern: /setInterval/, desc: 'setInterval usage' },
      { pattern: /crypto\./, desc: 'crypto API usage' },
    ];

    for (const { pattern, desc } of dangerousPatterns) {
      if (pattern.test(code)) {
        errors.push(`Security: ${desc} detected in composition code`);
      }
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }
}

// Singleton instance for convenience
export const validator = new CompositionValidator();

/**
 * Quick validation function for external use
 * @param {Object} manifest 
 * @returns {boolean}
 */
export function validateComposition(manifest) {
  return validator.validate(manifest).valid;
}

/**
 * Quick code validation
 * @param {string} code 
 * @returns {boolean}
 */
export function validateCompositionCode(code) {
  return validator.validateCode(code).valid;
}