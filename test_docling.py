import sys
import traceback
try:
    import docling
    print('Success!')
except Exception as e:
    traceback.print_exc()
