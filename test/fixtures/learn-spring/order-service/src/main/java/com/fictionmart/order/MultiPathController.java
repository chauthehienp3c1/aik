package com.fictionmart.order;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class MultiPathController {
  @GetMapping({"/paths/a", "/paths/b"})
  public void multi() {}
}