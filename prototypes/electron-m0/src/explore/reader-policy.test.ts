import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readerRequestDecision } from './reader-policy';

const url = 'https://example.test/document';
const decision = (method: string, resourceType = 'mainFrame', address = url) =>
  readerRequestDecision({ method, resourceType, url: address });

test('Explore original reader allows ordinary read requests and a local test page', () => {
  assert.equal(decision('GET'), 'allow');
  assert.equal(decision('HEAD'), 'allow');
  assert.equal(decision('GET', 'mainFrame', 'http://127.0.0.1:4000/doc'), 'allow');
});

test('Explore top-level form requests and method-preserving redirects remain blocked', () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'UNKNOWN']) {
    assert.equal(decision(method), 'submission-blocked');
    assert.equal(decision(method, 'mainFrame', 'https://example.test/redirected'), 'submission-blocked');
  }
});

test('Explore request gate preserves URL restrictions and does not claim to block subresources', () => {
  assert.equal(decision('GET', 'mainFrame', 'file:///tmp/document.html'), 'unsupported');
  assert.equal(decision('GET', 'mainFrame', 'http://example.test/document'), 'unsupported');
  assert.equal(decision('GET', 'mainFrame', 'https://name@example.test/document'), 'unsupported');
  assert.equal(decision('POST', 'xhr'), 'allow');
});
