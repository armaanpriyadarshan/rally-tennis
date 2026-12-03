# Footwork clips -> js/footdata.js: real movement between shots (side shuffles, crossover runs, recoveries), tracked from practice
# footage filmed from behind the baseline, put on the court through the court lines (see NOTES.md, footwork). Each clip: the
# nineteen joints frame by frame in the net's frame (x to the player's right, y up from the court, z toward the net; origin under
# his hips, metres for a 1.85 m man), the hips' path over the court (x, z), and which feet are down.
# usage: python3 footwork_export.py clips3.json ../js/footdata.js [ids to leave out, comma separated]
import sys, json, math
import numpy as np
JOINTS = ['pelvis', 'lhip', 'rhip', 'lknee', 'rknee', 'lankle', 'rankle', 'ltoe', 'rtoe', 'neck', 'head', 'lsho', 'rsho', 'lelb', 'relb', 'lwri', 'rwri', 'lhand', 'rhand']
C = json.load(open(sys.argv[1])); drop = set(int(x) for x in sys.argv[3].split(',')) if len(sys.argv) > 3 and sys.argv[3] else set(); out = []
for c in C:
    if c['id'] in drop: continue
    n = c['n']; Jx = np.stack([np.array(c['J'][j]).reshape(n, 3) for j in JOINTS], 1); root = np.array(c['root']).reshape(n, 2); pl = np.array(c['plant']).reshape(n, 2)
    # every frame about its own hips (the game moves the body; the clip moves the legs under it)
    P = Jx.copy(); P[..., 0] -= Jx[:, :1, 0]; P[..., 2] -= Jx[:, :1, 2]
    # a swing of the racket (the wrist fast against the hips) marks frames the matcher must not start from
    wr = np.stack([Jx[:, JOINTS.index('rwri')] - Jx[:, 0], Jx[:, JOINTS.index('lwri')] - Jx[:, 0]], 1); ws = np.linalg.norm(np.gradient(wr, axis=0), axis=2).max(1) * c['fps']
    swing = ws > 6.0; k = int(0.3 * c['fps']); sw = np.array([swing[max(0, i - k):i + k + 1].any() for i in range(n)])
    out.append(dict(id=c['id'], src=c['src'], kind=c['kind'], n=n, P=np.round(P, 3).reshape(n, -1).tolist(), root=np.round(root, 3).reshape(-1).tolist(),
                    plant=pl.reshape(-1).astype(int).tolist(), swing=sw.astype(int).tolist()))
    print(c['id'], c['kind'], n, 'swing frames', int(sw.sum()))
hdr = ('// Rally Pro - real footwork between shots: side shuffles, crossover runs, plants and recoveries, tracked from practice footage\n'
       '// filmed from behind the baseline and put on the court through the court lines (built by tools/footwork_export.py; see NOTES.md).\n'
       '// Each clip: P, the nineteen joints per frame in the net\'s frame (x to his right, y up, z toward the net; origin under his hips;\n'
       '// metres for a 1.85 m man); root, the hips\' path over the court (x, z per frame); plant, which feet are down (left, right per frame);\n'
       '// swing, frames within 0.3 s of a racket swing (not started from by the matcher).\n')
js = hdr + 'export const FOOT_FPS = 60;\nexport const FOOT_JOINTS = ' + json.dumps(JOINTS) + ';\nexport const FOOT = ' + json.dumps(out, separators=(',', ':')) + ';\n'
open(sys.argv[2], 'w').write(js); print('clips', len(out), 'frames', sum(o['n'] for o in out), 'bytes', len(js))
