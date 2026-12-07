'use strict';

class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuthError';
  }
}

class CancelledError extends Error {
  constructor(message = '任务已取消') {
    super(message);
    this.name = 'CancelledError';
  }
}

module.exports = { AuthError, CancelledError };
