package com.fictionmart.order;

public class DuplicateOrderException extends RuntimeException {
  public DuplicateOrderException(String ref) {
    super("duplicate order " + ref);
  }
}