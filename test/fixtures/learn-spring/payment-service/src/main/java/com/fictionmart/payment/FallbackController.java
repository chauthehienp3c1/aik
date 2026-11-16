package com.fictionmart.payment;

import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/fallback")
public class FallbackController {
  @RequestMapping("/portfolio")
  public String portfolio() {
    return "ok";
  }
}