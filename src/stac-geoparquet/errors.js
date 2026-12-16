export class ApiError extends Error {

  constructor(status, code, description) {
    super(description);
    this.status = status;
    this.code = code;
  }

  toJSON() {
    return { code: this.code, description: this.message };
  }

}

export const notFound = what => new ApiError(404, 'NotFound', `${what} not found`);
export const badRequest = description => new ApiError(400, 'BadRequest', description);
