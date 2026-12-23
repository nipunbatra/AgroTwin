/* Flame flipbook: a small 2D buoyant-flow simulation (semi-Lagrangian advection, vorticity confinement,
   Jacobi pressure) with fuel that burns out as it rises. Writes 32 frames of 128 x 192 as raw grey bytes, looped by cross-fade.
   gcc -O3 -march=native -ffast-math flames.c -o flames -lm && ./flames out.raw */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define W 192
#define H 288
#define I(x, y) ((y) * W + (x))
static float u[W * H], v[W * H], T[W * H], a[W * H], p[W * H], d[W * H], q[W * H], w[W * H];
static float samp(const float *f, float x, float y) { if (x < 0) x = 0; if (x > W - 1.01f) x = W - 1.01f; if (y < 0) y = 0; if (y > H - 1.01f) y = H - 1.01f; int i = x, j = y; float s = x - i, t = y - j; return (f[I(i, j)] * (1 - s) + f[I(i + 1, j)] * s) * (1 - t) + (f[I(i, j + 1)] * (1 - s) + f[I(i + 1, j + 1)] * s) * t; }
static void adv(float *f, float dt) { for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) a[I(x, y)] = samp(f, x - dt * u[I(x, y)], y - dt * v[I(x, y)]); memcpy(f, a, sizeof a); }
static float rnd(void) { return rand() / (float)RAND_MAX; }
int main(int c, char **g) {
  static unsigned char fr[48][192][128]; float ph[8], fq[8]; srand(5); for (int k = 0; k < 8; k++) { ph[k] = rnd() * 6.28f; fq[k] = 0.05f + rnd() * 0.17f; } int n = 0;
  for (int s = 0; n < 48; s++) {
    for (int y = 1; y < 14; y++) for (int x = 0; x < W; x++) { float e = fabsf(x - W / 2.f) / (W * 0.40f), m = 0; for (int k = 0; k < 8; k++) m += sinf(x * (0.04f + 0.055f * k) + ph[k] + s * fq[k]); float z = (1 - e * e) * (0.78f + 0.20f * m); if (e < 1 && z > 0) { float t = z > 1.1f ? 1.1f : z; if (t > T[I(x, y)]) T[I(x, y)] = t; v[I(x, y)] = 1.2f + 2.4f * t; u[I(x, y)] *= 0.6f; } }
    for (int i = 0; i < W * H; i++) { v[i] += 0.13f * T[i]; T[i] = T[i] * 0.992f - 0.0085f; if (T[i] < 0) T[i] = 0; u[i] *= 0.996f; v[i] *= 0.996f; }
    for (int y = 1; y < H - 1; y++) for (int x = 1; x < W - 1; x++) w[I(x, y)] = (v[I(x + 1, y)] - v[I(x - 1, y)] - u[I(x, y + 1)] + u[I(x, y - 1)]) * 0.5f;
    for (int y = 2; y < H - 2; y++) for (int x = 2; x < W - 2; x++) { float gx = fabsf(w[I(x + 1, y)]) - fabsf(w[I(x - 1, y)]), gy = fabsf(w[I(x, y + 1)]) - fabsf(w[I(x, y - 1)]), l = sqrtf(gx * gx + gy * gy) + 1e-5f; u[I(x, y)] += 0.30f * gy / l * w[I(x, y)]; v[I(x, y)] -= 0.30f * gx / l * w[I(x, y)]; }
    for (int y = 1; y < H - 1; y++) for (int x = 1; x < W - 1; x++) d[I(x, y)] = -0.5f * (u[I(x + 1, y)] - u[I(x - 1, y)] + v[I(x, y + 1)] - v[I(x, y - 1)]);
    for (int k = 0; k < 60; k++) { for (int y = 1; y < H - 1; y++) for (int x = 1; x < W - 1; x++) q[I(x, y)] = (p[I(x - 1, y)] + p[I(x + 1, y)] + p[I(x, y - 1)] + p[I(x, y + 1)] + d[I(x, y)]) * 0.25f; for (int x = 0; x < W; x++) { q[I(x, 0)] = q[I(x, 1)]; q[I(x, H - 1)] = 0; } for (int y = 0; y < H; y++) q[I(0, y)] = q[I(W - 1, y)] = 0; memcpy(p, q, sizeof p); }
    for (int y = 1; y < H - 1; y++) for (int x = 1; x < W - 1; x++) { u[I(x, y)] -= 0.5f * (p[I(x + 1, y)] - p[I(x - 1, y)]); v[I(x, y)] -= 0.5f * (p[I(x, y + 1)] - p[I(x, y - 1)]); }
    adv(T, 1); { static float u0[W * H], v0[W * H]; memcpy(u0, u, sizeof u); memcpy(v0, v, sizeof v); for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { float X = x - u0[I(x, y)], Y = y - v0[I(x, y)]; u[I(x, y)] = samp(u0, X, Y); v[I(x, y)] = samp(v0, X, Y); } for (int x = 0; x < W; x++) v[I(x, 0)] = 0; }
    if (s > 400 && s % 4 == 0) { for (int y = 0; y < 192; y++) for (int x = 0; x < 128; x++) { float t = samp(T, x * 1.5f, 13 + (191 - y) * 1.35f); t = t < 0.06f ? 0 : (t - 0.06f) / 0.85f; fr[n][y][x] = t > 1 ? 255 : (unsigned char)(255 * t); } n++; }
  }
  /* Cross-fade 16 extra frames so that the 32 frames loop. */
  for (int k = 0; k < 16; k++) { float b = (k + 1) / 17.f; for (int i = 0; i < 128 * 192; i++) { unsigned char *A = &fr[k][0][0] + i, *B = &fr[32 + k][0][0] + i; *A = (unsigned char)(b * *A + (1 - b) * *B); } }
  FILE *f = fopen(g[1], "wb"); fwrite(fr, 1, 32 * 128 * 192, f); fclose(f); return 0;
}
