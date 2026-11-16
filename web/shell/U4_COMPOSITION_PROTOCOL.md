# U4 Composition Protocol

The U4 Composition Protocol enables users to create, validate, preview, and deploy visual compositions in the Narad Shell.

## Components

### 1. Validator (`utils/validator.js`)
Fail-closed validation for composition manifests and code.

**Features:**
- Schema validation for manifest structure
- Component validation (id, type, props, events, permissions)
- Permission validation (allowlisted permissions only)
- Dependency validation (semver format)
- Security checks (dangerous pattern detection)
- Code validation (syntax + security patterns)
- Size limits (1MB manifest, 200 components max)

**Exports:**
- `CompositionValidator` class
- `validator` singleton instance
- `validateComposition(manifest)` - quick validation
- `validateCompositionCode(code)` - quick code validation

### 2. Composer (`components/Composer.js`)
Visual composition builder with drag-and-drop interface.

**Features:**
- Component palette with categorized components (UI, Logic)
- Visual editor with component tree
- Code editor with syntax highlighting (view-only)
- Manifest JSON editor with formatting
- Real-time validation with status indicator
- Sandboxed preview via ComposerCanvas
- Keyboard shortcuts (Ctrl+S, Ctrl+N, Ctrl+O, Ctrl+P, Ctrl+Shift+V)
- File operations (New, Load, Save)
- Responsive sidebar with tabs (Palette, Properties, Manifest)

**Tabs:**
- **Components** - Drag components to canvas
- **Properties** - Edit selected component props/events/permissions
- **Manifest** - Raw JSON editing with validation

**Canvas Modes:**
- **Visual** - Component tree and drag-drop
- **Code** - Generated component code
- **Preview** - Live sandboxed preview

### 3. ComposerCanvas (`components/ComposerCanvas.js`)
Sandboxed iframe for secure composition preview and execution.

**Security Model:**
- Sandboxed iframe with minimal permissions
- CSP headers restrict resources (no external connections)
- No `allow-same-origin` by default (prevents parent origin access)
- Secure postMessage communication with nonce validation
- Composition code validated before execution

**Features:**
- Load composition manifest
- Generate secure preview HTML with CSP
- Wait for ready signal with timeout
- Command channel for parent-to-iframe communication
- Configurable sandbox permissions
- Error handling and reporting

## Integration

### Shell App (`app.js`)
- Added Composer tab to navigation
- Initializes Composer and ComposerCanvas components
- Handles Composer events (save, preview, validate)
- Theme support (dark/light/system)

### Styles (`styles/shell.css`)
- Complete Composer styling
- Toolbar, sidebar, canvas, panels
- Component palette with drag states
- Code editor styling
- Preview iframe wrapper
- Status bar
- Responsive design (mobile sidebar collapse)

### Entry Point (`main.js`)
- Exports Composer, ComposerCanvas, validator

## Usage

### Creating a Composition
1. Click "Composer" tab in sidebar
2. Drag components from palette to canvas
3. Configure properties in Properties panel
4. Set entry component in manifest
5. Click "Validate" to check for errors
6. Click "Preview" to test in sandbox
7. Click "Save" to download JSON

### Composition Manifest Structure
```json
{
  "version": "1.0.0",
  "name": "My Composition",
  "description": "Description",
  "author": "Author",
  "license": "MIT",
  "entry": "main",
  "components": [
    {
      "id": "main",
      "type": "widget",
      "props": {},
      "events": {},
      "permissions": {}
    }
  ],
  "permissions": {},
  "dependencies": {},
  "metadata": {}
}
```

### Component Types
- `widget` - Basic UI widget
- `panel` - Container panel
- `modal` - Overlay dialog
- `overlay` - Screen overlay
- `command` - Terminal command
- `api` - External API integration
- `hook` - Lifecycle hook

### Permissions (Allowlisted)
- `network` - Network requests
- `storage` - LocalStorage/sessionStorage
- `clipboard` - Clipboard access
- `notifications` - Browser notifications
- `geolocation` - Location access
- `camera` - Camera access
- `microphone` - Microphone access
- `fullscreen` - Fullscreen API
- `payment` - Payment Request API

## Security

### Fail-Closed Validation
Any validation error or exception results in REJECT, never PASS.

### Sandboxed Execution
- Iframe runs with minimal sandbox permissions
- CSP prevents external resource loading
- No same-origin access without explicit opt-in
- PostMessage communication with origin validation
- Dangerous patterns blocked (eval, Function, innerHTML, etc.)

### Size Limits
- Manifest: 1MB max
- Components: 200 max
- Prevents DoS via large compositions

## Testing

Run tests:
```bash
python -m pytest tests/test_composition_validator.py -v
```

All 14 U4 tests + 57 existing tests pass.

## Sample Composition

See `sample-composition.json` for a System Health Dashboard example.

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| Ctrl+N | New Composition |
| Ctrl+O | Load Composition |
| Ctrl+S | Save Composition |
| Ctrl+P | Preview |
| Ctrl+Shift+V | Validate |