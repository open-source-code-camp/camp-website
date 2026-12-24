import type { CpLanguage } from '../types';

export const CP_LANGUAGE_FILES: Record<
  CpLanguage,
  { filename: string; short: string; badge: string; template: string }
> = {
  cpp: {
    filename: 'solution.cpp',
    short: 'C++20',
    badge: 'CPP',
    template: `#include <bits/stdc++.h>
using namespace std;

int main() {
  ios::sync_with_stdio(false);
  cin.tie(nullptr);

  // Read from standard input and print to standard output.
  return 0;
}
`,
  },
  python: {
    filename: 'solution.py',
    short: 'Python 3.14',
    badge: 'PY',
    template: `import sys


def solve() -> None:
    data = sys.stdin.read().split()
    if not data:
        return
    # Write your solution here and print the answer.


if __name__ == "__main__":
    solve()
`,
  },
  java: {
    filename: 'Main.java',
    short: 'Java 25',
    badge: 'JAVA',
    template: `import java.io.*;
import java.util.*;

public class Main {
  public static void main(String[] args) throws Exception {
    Scanner sc = new Scanner(System.in);
    // Keep public class name as Main.
  }
}
`,
  },
  c: {
    filename: 'solution.c',
    short: 'C (GCC 15)',
    badge: 'C',
    template: `#include <stdio.h>

int main(void) {
  // Read from stdin and print to stdout.
  return 0;
}
`,
  },
  javascript: {
    filename: 'solution.js',
    short: 'Node 24',
    badge: 'JS',
    template: `const fs = require('fs');

function solve(input) {
  const tokens = input.trim().split(/\\s+/);
  // Print output with console.log
}

solve(fs.readFileSync(0, 'utf8'));
`,
  },
  typescript: {
    filename: 'solution.ts',
    short: 'TypeScript (Deno)',
    badge: 'TS',
    template: `const raw = await new Response(Deno.stdin.readable).text();
const tokens = raw.trim().split(/\\s+/);

// Print output with console.log
void tokens;
`,
  },
  go: {
    filename: 'main.go',
    short: 'Go 1.26',
    badge: 'GO',
    template: `package main

import (
\t"bufio"
\t"fmt"
\t"os"
)

func main() {
\tin := bufio.NewReader(os.Stdin)
\t_ = in
\t_ = fmt.Sprint()
}
`,
  },
  rust: {
    filename: 'main.rs',
    short: 'Rust 1.93',
    badge: 'RS',
    template: `use std::io::{self, Read};

fn main() {
    let mut input = String::new();
    io::stdin().read_to_string(&mut input).unwrap();
    let _tokens: Vec<&str> = input.split_whitespace().collect();
}
`,
  },
};

export function isStarterTemplate(code: string): boolean {
  const trimmed = String(code || '').trim();
  if (!trimmed) return true;
  return Object.values(CP_LANGUAGE_FILES).some(
    (entry) => entry.template.trim() === trimmed,
  );
}
