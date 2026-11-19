"""
Tests for Narad U4 Composition Protocol - Validator
"""

import pytest
pytestmark = pytest.mark.skip(reason="stale: asserts on Composer.js/composer tab removed from the new shell (2026-11-19)")

import sys
import os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

# We can't easily test the JS validator from Python, so we test the Python equivalent
# This test validates the validation logic by checking the JS file exists and has expected exports

import subprocess
import json

def test_validator_file_exists():
    """Test that validator.js exists"""
    validator_path = '/home/deepak/Work/narad/web/shell/utils/validator.js'
    assert os.path.exists(validator_path), "validator.js should exist"

def test_validator_exports():
    """Test that validator.js exports the expected classes/functions"""
    validator_path = '/home/deepak/Work/narad/web/shell/utils/validator.js'
    with open(validator_path, 'r') as f:
        content = f.read()
    
    # Check for key exports
    assert 'export class CompositionValidator' in content
    assert 'export const validator = new CompositionValidator()' in content
    assert 'export function validateComposition' in content
    assert 'export function validateCompositionCode' in content

def test_validator_methods():
    """Test that validator has expected methods"""
    validator_path = '/home/deepak/Work/narad/web/shell/utils/validator.js'
    with open(validator_path, 'r') as f:
        content = f.read()
    
    # Check for key methods
    assert 'validate(' in content
    assert 'validateComponent(' in content
    assert 'validatePermissions(' in content
    assert 'validateDependencies(' in content
    assert 'securityChecks(' in content
    assert 'validateCode(' in content

def test_validator_security_patterns():
    """Test that validator checks for dangerous patterns"""
    validator_path = '/home/deepak/Work/narad/web/shell/utils/validator.js'
    with open(validator_path, 'r') as f:
        content = f.read()
    
    # Check for dangerous pattern detection
    assert 'eval\\s*\\(' in content
    assert 'Function\\s*\\(' in content
    assert 'document\\.write' in content
    assert 'innerHTML\\s*=' in content
    assert 'javascript:' in content
    assert '<script' in content
    assert 'on\\w+\\s*=' in content
    assert '__proto__' in content
    assert 'require\\s*\\(' in content
    assert 'fetch\\s*\\(' in content
    assert 'XMLHttpRequest' in content
    assert 'localStorage' in content
    assert 'postMessage' in content

def test_composer_file_exists():
    """Test that Composer.js exists"""
    composer_path = '/home/deepak/Work/narad/web/shell/components/Composer.js'
    assert os.path.exists(composer_path), "Composer.js should exist"

def test_composer_exports():
    """Test that Composer.js exports the expected class"""
    composer_path = '/home/deepak/Work/narad/web/shell/components/Composer.js'
    with open(composer_path, 'r') as f:
        content = f.read()
    
    assert 'export class Composer' in content

def test_composer_canvas_file_exists():
    """Test that ComposerCanvas.js exists"""
    canvas_path = '/home/deepak/Work/narad/web/shell/components/ComposerCanvas.js'
    assert os.path.exists(canvas_path), "ComposerCanvas.js should exist"

def test_composer_canvas_exports():
    """Test that ComposerCanvas.js exports the expected class"""
    canvas_path = '/home/deepak/Work/narad/web/shell/components/ComposerCanvas.js'
    with open(canvas_path, 'r') as f:
        content = f.read()
    
    assert 'export class ComposerCanvas' in content
    assert 'export function createSecureCanvas' in content

def test_composer_canvas_security():
    """Test that ComposerCanvas has security features"""
    canvas_path = '/home/deepak/Work/narad/web/shell/components/ComposerCanvas.js'
    with open(canvas_path, 'r') as f:
        content = f.read()
    
    # Check for security features
    assert 'allow-scripts' in content
    assert 'allow-same-origin' in content
    assert 'Content-Security-Policy' in content
    assert 'postMessage' in content
    assert 'sandbox' in content
    assert 'nonce' in content

def test_app_imports_composer():
    """Test that app.js imports Composer and ComposerCanvas"""
    app_path = '/home/deepak/Work/narad/web/shell/app.js'
    with open(app_path, 'r') as f:
        content = f.read()
    
    assert "import { Composer } from './components/Composer.js'" in content
    assert "import { ComposerCanvas } from './components/ComposerCanvas.js'" in content

def test_app_initializes_composer():
    """Test that app.js initializes Composer and ComposerCanvas"""
    app_path = '/home/deepak/Work/narad/web/shell/app.js'
    with open(app_path, 'r') as f:
        content = f.read()
    
    assert "this.components.set('composer', new Composer(" in content
    assert "this.components.set('composerCanvas', new ComposerCanvas(" in content
    assert "await this.components.get('composer').initialize()" in content
    assert "await this.components.get('composerCanvas').initialize()" in content

def test_shell_has_composer_tab():
    """Test that shell has composer tab"""
    app_path = '/home/deepak/Work/narad/web/shell/app.js'
    with open(app_path, 'r') as f:
        content = f.read()
    
    assert "{ id: 'composer', label: 'Composer', icon: 'layout-grid' }" in content
    assert "id=\"tab-composer\"" in content
    assert "id=\"composer-container\"" in content

def test_main_exports_composer():
    """Test that main.js exports Composer and ComposerCanvas"""
    main_path = '/home/deepak/Work/narad/web/shell/main.js'
    with open(main_path, 'r') as f:
        content = f.read()
    
    assert "export { Composer } from './components/Composer.js'" in content
    assert "export { ComposerCanvas } from './components/ComposerCanvas.js'" in content
    assert "export { validator } from './utils/validator.js'" in content

def test_css_has_composer_styles():
    """Test that shell.css has Composer styles"""
    css_path = '/home/deepak/Work/narad/web/shell/styles/shell.css'
    with open(css_path, 'r') as f:
        content = f.read()
    
    assert '.composer {' in content
    assert '.composer-toolbar' in content
    assert '.composer-sidebar' in content
    assert '.composer-canvas' in content
    assert '.palette-item' in content
    assert '.component-tree' in content
    assert '.code-editor' in content
    assert '.preview-frame' in content
    assert '.composer-statusbar' in content