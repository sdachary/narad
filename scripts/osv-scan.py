#!/usr/bin/env python3
# OSV vulnerability scanner
import subprocess, sys, json, os

def scan_requirements(req_file='requirements.txt'):
    if not os.path.exists(req_file):
        print(f'{req_file} not found')
        return 1
    result = subprocess.run(['osv-scanner', 'scan', req_file], capture_output=True, text=True)
    print(result.stdout)
    if result.stderr:
        print(result.stderr, file=sys.stderr)
    return result.returncode

if __name__ == '__main__':
    sys.exit(scan_requirements(sys.argv[1] if len(sys.argv) > 1 else 'requirements.txt'))
