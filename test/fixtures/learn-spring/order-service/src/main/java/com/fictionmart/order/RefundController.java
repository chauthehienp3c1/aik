package com.fictionmart.order;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class RefundController {
  @PostMapping(
      "/refund")
  public void refund() {}
}