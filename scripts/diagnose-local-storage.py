"""Read metadata only; never hydrate files, delete caches, follow links or open SQLite."""
import argparse
import json
import os
from pathlib import Path
import shutil
import time


def inventory(path, seconds=10):
    path=Path(path)
    result={'path':str(path),'exists':path.exists(),'files':0,'logicalBytes':0,'skippedLinks':0,
            'offlineOrRecallFiles':0,'complete':True}
    if not result['exists']:
        return result
    deadline=time.monotonic()+seconds
    pending=[path]
    while pending:
        if time.monotonic()>deadline:
            result['complete']=False
            break
        current=pending.pop()
        try:
            with os.scandir(current) as entries:
                for entry in entries:
                    metadata=entry.stat(follow_symlinks=False)
                    attrs=getattr(metadata,'st_file_attributes',0)
                    if entry.is_symlink() or attrs & 0x400:  # reparse points include junctions/OneDrive
                        result['skippedLinks']+=1
                        if entry.is_dir(follow_symlinks=False): continue
                    if entry.is_dir(follow_symlinks=False):
                        pending.append(Path(entry.path))
                    elif entry.is_file(follow_symlinks=False):
                        result['files']+=1
                        result['logicalBytes']+=metadata.st_size
                        if attrs & (0x1000|0x40000|0x400000): result['offlineOrRecallFiles']+=1
        except OSError:
            result['complete']=False
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--checkouts-root',type=Path)
    parser.add_argument('--output',type=Path)
    args=parser.parse_args()
    home=Path.home()
    local=Path(os.environ.get('LOCALAPPDATA',home/'AppData/Local'))
    paths=[home/'.m2/repository',home/'.m2/wrapper',local/'npm-cache',local/'FiscalStudy/dependencies',
           local/'FiscalStudy/synthetic',Path(__file__).resolve().parents[1]]
    if args.checkouts_root:
        paths.extend(p for p in args.checkouts_root.iterdir() if p.is_dir() and p.name.startswith('fiscalstudy'))
    result={'volumes':{'system':{'path':str(home.anchor),'freeBytes':shutil.disk_usage(home).free,
                               'totalBytes':shutil.disk_usage(home).total}},
            'inventory':[inventory(p) for p in paths],
            'notes':['Logical sizes are metadata, not physical allocation. Links/junction directories are skipped.',
                     'No file contents, database records or personal temporary directories inspected. No deletion performed.']}
    output=json.dumps(result,ensure_ascii=False,indent=2)
    if args.output:
        args.output.write_text(output,encoding='utf-8')
    print(output)


if __name__=='__main__': main()
