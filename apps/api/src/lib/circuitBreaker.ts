import CircuitBreaker from 'opossum';
import logger from '../utils/logger';

/**
 * Circuit Breaker Configuration
 *
 * Circuit breaker pattern prevents cascading failures by:
 * 1. Monitoring failure rate of external services
 * 2. "Opening" the circuit (blocking requests) when failures exceed threshold
 * 3. Allowing periodic test requests to check if service has recovered
 * 4. "Closing" the circuit when service is healthy again
 *
 * Benefits:
 * - Prevents slow/failing services from blocking your API
 * - Fails fast instead of waiting for timeouts
 * - Auto-recovery when service comes back online
 * - Better user experience (quick failure vs slow timeout)
 */

export interface CircuitBreakerOptions {
  timeout?: number; // Request timeout in ms (default: 10000)
  errorThresholdPercentage?: number; // % failures to open circuit (default: 50)
  resetTimeout?: number; // Time before retry in ms (default: 30000)
  rollingCountTimeout?: number; // Time window for measuring failures (default: 10000)
  rollingCountBuckets?: number; // Number of buckets in window (default: 10)
  name?: string; // Circuit breaker name for logging
}

const DEFAULT_OPTIONS: CircuitBreakerOptions = {
  timeout: 10000, // 10 second timeout for email sends
  errorThresholdPercentage: 50, // Open circuit if 50% of requests fail
  resetTimeout: 30000, // Try again after 30 seconds
  rollingCountTimeout: 10000, // Measure failures over 10 second window
  rollingCountBuckets: 10, // 10 buckets of 1 second each
};

/**
 * Create a circuit breaker for an async function
 */
export function createCircuitBreaker<T extends (...args: any[]) => Promise<any>>(
  fn: T,
  options: CircuitBreakerOptions = {}
): CircuitBreaker<any[], any> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const name = opts.name || fn.name || 'unknown';

  const breaker = new CircuitBreaker(fn, {
    timeout: opts.timeout,
    errorThresholdPercentage: opts.errorThresholdPercentage,
    resetTimeout: opts.resetTimeout,
    rollingCountTimeout: opts.rollingCountTimeout,
    rollingCountBuckets: opts.rollingCountBuckets,
    name,
  });

  // Log circuit breaker state changes
  breaker.on('open', () => {
    logger.error(
      { circuit: name },
      `🔴 Circuit breaker OPENED - ${name} is failing, blocking requests`
    );
  });

  breaker.on('halfOpen', () => {
    logger.warn({ circuit: name }, `🟡 Circuit breaker HALF-OPEN - Testing ${name} recovery`);
  });

  breaker.on('close', () => {
    logger.info({ circuit: name }, `🟢 Circuit breaker CLOSED - ${name} is healthy again`);
  });

  breaker.on('success', (result) => {
    logger.debug({ circuit: name }, `✅ Circuit breaker success - ${name}`);
  });

  breaker.on('failure', (error) => {
    logger.warn({ circuit: name, error: error.message }, `❌ Circuit breaker failure - ${name}`);
  });

  breaker.on('timeout', () => {
    logger.warn(
      { circuit: name },
      `⏱️ Circuit breaker timeout - ${name} exceeded ${opts.timeout}ms`
    );
  });

  breaker.on('reject', () => {
    logger.warn(
      { circuit: name },
      `🚫 Circuit breaker REJECTED - ${name} circuit is open, request blocked`
    );
  });

  // Fallback function when circuit is open
  breaker.fallback(() => {
    logger.info(
      { circuit: name },
      `Circuit breaker fallback triggered for ${name} - graceful degradation`
    );
    // Return a resolved promise so the API doesn't block
    return Promise.resolve(undefined);
  });

  return breaker;
}

/**
 * Get circuit breaker stats for monitoring
 */
export function getCircuitBreakerStats(breaker: CircuitBreaker): Record<string, any> {
  return {
    name: breaker.name,
    state: breaker.opened ? 'open' : breaker.halfOpen ? 'half-open' : 'closed',
    stats: breaker.stats,
  };
}
