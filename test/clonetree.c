// Clones a folder on macOS in one system call (APFS copy-on-write). test/helpers.mjs compiles it for copyTree.
#include <stdio.h>
#include <sys/clonefile.h>

int main(int argc, char **argv) {
  if (argc != 3) {
    fprintf(stderr, "usage: clonetree <source> <destination>\n");
    return 2;
  }
  if (clonefile(argv[1], argv[2], CLONE_NOFOLLOW) != 0) {
    perror("clonefile");
    return 1;
  }
  return 0;
}
