export class UnrelatedGuard {
  readonly allows = true;

  canActivate() {
    return this.allows;
  }
}
